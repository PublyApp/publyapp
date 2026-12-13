using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Roles.Handlers.Staff;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

/// <summary>
/// Tenant self-service role list. The tenant id comes from the authenticated
/// request context (membership-verified by the tenant auth filter), never from
/// the client; the row shape, query and validator are the staff ones.
/// </summary>
public sealed class FindTenantRolesForTenant {
	public static async Task<
		Results<
			Ok<FindTenantRolesAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] FindTenantRolesAsStaffQuery query,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		return await FindTenantRolesList.FindAsync(
			tenantId,
			query,
			tenantRoleService,
			cancellationToken
		);
	}
}
