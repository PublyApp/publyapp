using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class FindTenantRolesAsStaff {
	public static async Task<
		Results<
			Ok<FindTenantRolesAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[FromRoute] string tenantId,
		[AsParameters] FindTenantRolesAsStaffQuery findTenantRolesAsStaffQuery,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest("Invalid tenant ID", ResponseKeys.MalformedId);
		}

		return await FindTenantRolesList.FindAsync(
			tenantIdGuid,
			findTenantRolesAsStaffQuery,
			tenantRoleService,
			cancellationToken
		);
	}
}
