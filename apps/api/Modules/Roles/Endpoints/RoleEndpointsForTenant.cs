using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Roles.Handlers;
using PublyApp.Api.Modules.Roles.Handlers.Tenant;

namespace PublyApp.Api.Modules.Roles.Endpoints;

public static class RoleEndpointsForTenant {
	public static IEndpointRouteBuilder MapRoleEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Roles.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Roles");

		group.MapGet(
				Routes.Roles.ForTenant.Find,
				FindTenantRolesForTenant.Handle
			)
			.WithName("FindTenantRolesForTenant")
			.RequireRateLimiting(
				ApiRateLimitPolicies.HeavySearchList
			)
			.WithSummary("Find the roles of the current tenant")
			.WithReqQueryValidation<FindTenantRolesAsStaffQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Roles.VIEW]);

		group.MapGet(
				Routes.Roles.ForTenant.Get,
				GetTenantRoleForTenant.Handle
			)
			.WithName("GetTenantRoleForTenant")
			.WithSummary("Get a role of the current tenant with its permission keys")
			.WithTenantPermission([AppPermissions.Tenant.Roles.VIEW]);

		group.MapGet(
				Routes.Roles.ForTenant.Permissions,
				FindTenantRolePermissionsForTenant.Handle
			)
			.WithName("FindTenantRolePermissionsForTenant")
			.WithSummary("Find the permission keys granted by a role of the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Roles.VIEW]);

		return routes;
	}
}
