using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

public class GetTenantRoleForTenantResponse {
	public required TenantRoleItem Role { get; init; }

	/// <summary>
	/// Stored permission keys. Empty for the full-access role, which grants
	/// everything without storing rows: read <c>Role.IsFullAccess</c> first.
	/// </summary>
	public required List<string> PermissionKeys { get; init; }
}

/// <summary>
/// Tenant self-service role detail: the role itself plus its permission keys,
/// so a page opened on a direct link needs no list page to learn the role's name
/// or full-access flag. A role of another tenant answers 404, like a missing one.
/// </summary>
public sealed class GetTenantRoleForTenant {
	public static async Task<
		Results<
			Ok<GetTenantRoleForTenantResponse>,
			AppBadRequestHttpResult,
			AppNotFoundHttpResult
		>
	> Handle(
		[FromRoute] string roleId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid roleId",
				ResponseKeys.MalformedId
			);
		}

		var role = await tenantRoleService.GetTenantRoleByIdAsync(
			new GetTenantRoleByIdArgs(TenantId: tenantId, RoleId: roleIdGuid),
			cancellationToken
		);
		if (role is not GetTenantRoleByIdResult.Success roleSuccess) {
			return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
		}

		var keys = await tenantRoleService.FindTenantRolePermissionKeysAsync(
			new FindTenantRolePermissionKeysArgs(TenantId: tenantId, RoleId: roleIdGuid),
			cancellationToken
		);
		if (keys is not FindTenantRolePermissionKeysResult.Success keysSuccess) {
			return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
		}

		return TypedResults.Ok(new GetTenantRoleForTenantResponse {
			Role = roleSuccess.Role,
			PermissionKeys = keysSuccess.PermissionKeys,
		});
	}
}
