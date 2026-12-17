using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Auth.Handlers;

public class GetScopeAuthDataQuery {
	[FromQuery(Name = "scope")]
	public string Scope { get; set; } = string.Empty;

	public bool IsStaffScope() {
		return string.Equals(this.Scope, "staff", StringComparison.Ordinal);
	}

	public Guid GetTenantScopeId() {
		return Guid.TryParse(
			this.Scope, out var tenantId
		)
			? tenantId
			: Guid.Empty;
	}
}

public class GetScopeAuthDataQueryValidator
	: AbstractValidator<GetScopeAuthDataQuery> {
	public GetScopeAuthDataQueryValidator() {
		// Scope validation is handled in the handler because "staff" and tenant GUIDs share
		// one endpoint contract and we still want membership failures to return 403.
		// We allow empty string here so handler can return security-appropriate 403
		// instead of 422 (which would leak whether the scope format is valid).
		// This preserves the security pattern: don't tell clients which tenant scopes exist.
	}
}

public class GetScopeAuthDataTenant {
	public Guid Id { get; set; }
	public string Name { get; set; } = string.Empty;
	public string Code { get; set; } = string.Empty;
	public List<RoleItem> Roles { get; set; } = [];
	public bool IsAdmin { get; set; } = false;
	public List<string> Permissions { get; set; } = [];
}

public class GetScopeAuthDataStaff {
	public string Code { get; set; } = "staff";
	public List<RoleItem> Roles { get; set; } = [];
	public bool IsAdmin { get; set; } = false;
	public List<string> Permissions { get; set; } = [];
}

public sealed class GetScopeAuthData {
	public static async Task<
		Results<
			Ok<GetScopeAuthDataStaff>,
			Ok<GetScopeAuthDataTenant>,
			AppForbiddenHttpResult
		>
	> Handle(
		IRequestAuthContext authContext,
		ILogger<GetScopeAuthData> logger,
		[AsParameters] GetScopeAuthDataQuery query,
		[FromServices] ITenantService tenantService,
		[FromServices] IAccountService accountService,
		[FromServices] IRoleService roleService,
		[FromServices] IPermissionService permissionService,
		CancellationToken cancellationToken
	) {
		if (!authContext.IsAuthenticated) {
			if (logger.IsEnabled(LogLevel.Error)) {
				logger.LogError("{@GetScopeAuthData}", new {
					UserId = authContext.UserId,
					HasSessionToken = authContext.SessionToken is not null
				});
			}
			throw new InvalidOperationException("GetScopeAuthData must be set behind SessionAuthFilter.");
		}

		if (authContext.UserId is not Guid userId) {
			throw new InvalidOperationException($"{nameof(authContext.UserId)} is not a GUID");
		}

		if (query.IsStaffScope()) {
			return await GetScopeAuthData._GetStaffAuthDataAsync(
				authContext,
				userId,
				query,
				logger,
				accountService,
				roleService,
				permissionService,
				cancellationToken
			);
		}

		return await GetScopeAuthData._HandleTenantScopeAsync(
			authContext, logger, query, tenantService, accountService, roleService, permissionService, userId, cancellationToken
		);
	}

	private static async Task<
		Results<
			Ok<GetScopeAuthDataStaff>,
			Ok<GetScopeAuthDataTenant>,
			AppForbiddenHttpResult
		>
	> _HandleTenantScopeAsync(
		IRequestAuthContext authContext,
		ILogger<GetScopeAuthData> logger,
		GetScopeAuthDataQuery query,
		ITenantService tenantService,
		IAccountService accountService,
		IRoleService roleService,
		IPermissionService permissionService,
		Guid userId,
		CancellationToken cancellationToken
	) {
		var tenantId = query.GetTenantScopeId();

		// Invalid tenant ID format, or an impersonation session asking for another tenant than its
		// own: give the same generic 403 as non-membership (don't reveal if the tenant exists).
		if (tenantId == Guid.Empty || !authContext.MayActOnTenant(tenantId)) {
			return TypedProblems.Forbidden(
				"User does not have access to this tenant",
				ResponseKeys.Forbidden
			);
		}

		// SECURITY (D9): Check membership FIRST - before revealing any tenant info
		// This prevents attackers from probing tenant IDs (they always get 403, never 404)
		var tenantAccount = await accountService.GetUserTenantAccountAsync(
			userId,
			tenantId,
			cancellationToken
		);

		if (tenantAccount is null) {
			// User is not a member - give generic 403 (don't reveal if tenant exists)
			if (logger.IsEnabled(LogLevel.Warning)) {
				logger.LogWarning(
					"Attempt to access tenant auth data by user who is not a member, {@LogData}",
					new {
						UserId = userId,
						Scope = query.Scope,
					}
				);
			}

			return TypedProblems.Forbidden(
				"User does not have access to this tenant",
				ResponseKeys.Forbidden
			);
		}

		// User IS a member - now safe to load tenant details
		var tenant = await tenantService.GetTenantByIdIncludingSuspendedAsync(
			tenantId,
			cancellationToken
		);

		if (tenant is null) {
			// Tenant was deleted - member loses access
			return TypedProblems.Forbidden(
				"User does not have access to this tenant",
				ResponseKeys.Forbidden
			);
		}

		// Check if tenant is suspended - only members see this specific message
		if (tenant.IsSuspended()) {
			return TypedProblems.Forbidden(
				"This tenant has been suspended",
				ResponseKeys.TenantSuspended
			);
		}

		// Check tenant is in a valid state (Active only at this point)
		if (!tenant.IsActive()) {
			// Pending/non-active tenants - treat as inaccessible
			return TypedProblems.Forbidden(
				"User does not have access to this tenant",
				ResponseKeys.Forbidden
			);
		}

		// Roles come from RoleService, which does not check the account status, while Permissions
		// and IsAdmin come from PermissionService, which excludes a suspended account. The payload
		// may therefore list roles for a suspended account with empty permissions; the filters
		// follow PermissionService, so nothing is granted. No shared usable-account specification
		// exists to reuse, and a second copy of that rule is not added here.
		var tenantRoleItems = await roleService.GetUserRolesWithPermissionsForTenantAsync(
			userId,
			tenantId,
			cancellationToken
		);

		// Same computation as the authorization filters, with no write-side max-roles cap, so the
		// UI never shows more or less than the filters grant.
		var tenantPermissionSet = await permissionService.GetTenantPermissionsAsync(
			userId,
			tenantId
		);

		return TypedResults.Ok(
			new GetScopeAuthDataTenant {
				Id = tenantId,
				Name = tenant.Name,
				Code = tenant.Code,
				Roles = tenantRoleItems,
				IsAdmin = PermissionLogic.IsFullAccess(tenantPermissionSet),
				Permissions = tenantPermissionSet.ToList()
			}
		);
	}

	private static async Task<
		Results<
			Ok<GetScopeAuthDataStaff>,
			Ok<GetScopeAuthDataTenant>,
			AppForbiddenHttpResult
		>
	> _GetStaffAuthDataAsync(
		IRequestAuthContext authContext,
		Guid userId,
		GetScopeAuthDataQuery query,
		ILogger<GetScopeAuthData> logger,
		IAccountService accountService,
		IRoleService roleService,
		IPermissionService permissionService,
		CancellationToken cancellationToken
	) {
		// Staff scope reuses this payload shape with a reserved scope identifier.
		// An impersonation session is for one tenant and never gets it.
		var isUserStaffUser = authContext.MayActOnStaffSurface()
			&& await accountService.IsUserStaffUserAsync(userId, cancellationToken);

		if (!isUserStaffUser) {
			if (logger.IsEnabled(LogLevel.Warning)) {
				logger.LogWarning(
					"Attempt to access staff auth data by user who is not a staff member, {@LogData}",
					new {
						UserId = userId,
						Scope = query.Scope,
					}
				);
			}

			return TypedProblems.Forbidden("User is not a staff member", ResponseKeys.NotAStaffUser);
		}

		// Get the user's roles and permissions for the staff scope
		var staffRoleItems = await roleService.GetStaffRolesWithPermissionsAsync(
			userId,
			cancellationToken: cancellationToken
		);

		// Same computation as the authorization filters: a soft-deleted permission grants nothing.
		var staffPermissionSet = await permissionService.GetPermissionsAsync(userId);

		return TypedResults.Ok(
			new GetScopeAuthDataStaff {
				Code = "staff",
				Roles = staffRoleItems,
				IsAdmin = PermissionLogic.IsFullAccess(staffPermissionSet),
				Permissions = staffPermissionSet.ToList()
			}
		);
	}
}
