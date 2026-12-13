using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class FindTenantRolePermissionsAsStaff {
	public static async Task<Results<
		Ok<FindTenantRolePermissionsAsStaffResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromRoute] string roleId,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		return await FindTenantRolePermissionsList.FindAsync(
			tenantIdGuid,
			roleId,
			tenantRoleService,
			cancellationToken
		);
	}
}
