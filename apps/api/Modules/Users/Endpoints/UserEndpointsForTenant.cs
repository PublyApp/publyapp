using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Users.Handlers;
using PublyApp.Api.Modules.Users.Handlers.Staff;
using PublyApp.Api.Modules.Users.Handlers.Tenant;

namespace PublyApp.Api.Modules.Users.Endpoints;

public static class UserEndpointsForTenant {
	public static IEndpointRouteBuilder MapUserEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Users.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Users");

		group.MapGet(
				Routes.Users.ForTenant.Find,
				FindTenantUsersForTenant.Handle
			)
			.WithName("FindTenantUsersForTenant")
			.WithSummary("Find the members of the current tenant")
			.WithReqQueryValidation<FindTenantUsersAsStaffQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Members.VIEW]);

		group.MapPost(
				Routes.Users.ForTenant.Invite,
				InviteTenantUserForTenant.Handle
			)
			.WithName("InviteTenantUserForTenant")
			.RequireRateLimiting(ApiRateLimitPolicies.TenantEmailOperation)
			.WithSummary("Invite a person into the current tenant")
			.WithReqBodyValidation<CreateInvitationForTenantAsStaffBody>()
			.WithTenantPermission([AppPermissions.Tenant.Invitations.CREATE]);

		return routes;
	}
}
