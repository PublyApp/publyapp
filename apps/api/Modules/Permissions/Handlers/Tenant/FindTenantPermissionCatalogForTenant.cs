using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Permissions.Handlers.Staff;
using PublyApp.Api.Modules.Permissions.Services;

namespace PublyApp.Api.Modules.Permissions.Handlers.Tenant;

/// <summary>
/// Tenant self-service permission catalog (labels and descriptions of every
/// tenant-scope permission), the read-only matrix's column source. Same
/// catalog service, query and validator as the staff view.
/// </summary>
public sealed class FindTenantPermissionCatalogForTenant {
	public static async Task<
		Results<
			Ok<Dictionary<string, Dictionary<string, PermissionAsStaffItem>>>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] FindTenantPermissionsQuery query,
		[FromServices] IPermissionAsStaffService permissionService,
		CancellationToken cancellationToken
	) {
		var permissions = await permissionService.FindTenantPermissionsAsync(
			query.GetLanguage(),
			cancellationToken: cancellationToken
		);

		return TypedResults.Ok(permissions);
	}
}
