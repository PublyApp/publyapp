using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

public class FindTenantRolesForTenantResult : CursorPaginatedResult<TenantRoleForTenantItem> { }

/// <summary>
/// Tenant self-service role list. The tenant id comes from the authenticated
/// request context (membership-verified by the tenant auth filter), never from
/// the client; the row query and validator are the staff ones, and each row also
/// says whether the current member may give that role (the rule of the role-giving guard).
/// </summary>
public sealed class FindTenantRolesForTenant {
	public static async Task<
		Results<
			Ok<FindTenantRolesForTenantResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] FindTenantRolesAsStaffQuery query,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var found = await FindTenantRolesList.FindAsync(
			tenantId,
			query,
			tenantRoleService,
			cancellationToken
		);
		if (found.Result is not Ok<FindTenantRolesAsStaffResult> { Value: { } page }) {
			return (AppBadRequestHttpResult)found.Result;
		}

		var givable = await roleAssignmentGuard.FindGivableRoleIdsAsync(
			RoleAssignmentActor.InTenant(authContext.GetRequiredTenantAccount().UserId, tenantId),
			page.Data.Select(role => role.Id).ToList(),
			cancellationToken
		);

		return TypedResults.Ok(new FindTenantRolesForTenantResult {
			Data = page.Data.Select(role => TenantRoleForTenantItem.From(role, givable.Contains(role.Id))).ToList(),
			NextCursor = page.NextCursor,
		});
	}
}
