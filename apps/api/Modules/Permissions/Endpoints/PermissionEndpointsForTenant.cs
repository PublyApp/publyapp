using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Permissions.Handlers.Staff;
using PublyApp.Api.Modules.Permissions.Handlers.Tenant;

namespace PublyApp.Api.Modules.Permissions.Endpoints;

public static class PermissionEndpointsForTenant {
	public static IEndpointRouteBuilder MapPermissionEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Permissions.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Permissions");

		group.MapGet(
				Routes.Permissions.ForTenant.Catalog,
				FindTenantPermissionCatalogForTenant.Handle
			)
			.WithName("FindTenantPermissionCatalogForTenant")
			.RequireRateLimiting(
				ApiRateLimitPolicies.HeavySearchList
			)
			.WithSummary("Find the tenant permission catalog (read-only role matrix)")
			.WithReqQueryValidation<FindTenantPermissionsQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Roles.VIEW]);

		return routes;
	}
}
