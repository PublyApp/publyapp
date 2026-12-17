using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Invitations.Handlers;
using PublyApp.Api.Modules.Invitations.Handlers.Tenant;

namespace PublyApp.Api.Modules.Invitations.Endpoints;

public static class InvitationEndpointsForTenant {
	public static IEndpointRouteBuilder MapInvitationEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Invitations.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Invitations");

		group.MapGet(
				Routes.Invitations.ForTenant.Find,
				FindInvitationsForTenant.Handle
			)
			.WithName("FindInvitationsForTenant")
			.WithSummary("Find the invitations of the current tenant, pending by default")
			.WithReqQueryValidation<FindInvitationsForTenantAsStaffQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Invitations.VIEW]);

		return routes;
	}
}
