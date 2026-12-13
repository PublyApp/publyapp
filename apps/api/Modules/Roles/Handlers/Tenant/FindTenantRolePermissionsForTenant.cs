using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Roles.Handlers.Staff;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

/// <summary>
/// Tenant self-service read of one role's permission keys. A role of another
/// tenant answers 404, exactly like a missing one.
/// </summary>
public sealed class FindTenantRolePermissionsForTenant {
	public static async Task<
		Results<
			Ok<FindTenantRolePermissionsAsStaffResult>,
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

		return await FindTenantRolePermissionsList.FindAsync(
			tenantId,
			roleId,
			tenantRoleService,
			cancellationToken
		);
	}
}
