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
			.RequireRateLimiting(ApiRateLimitPolicies.HeavySearchList)
			.WithSummary("Find the invitations of the current tenant, pending by default")
			.WithReqQueryValidation<FindInvitationsForTenantAsStaffQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Invitations.VIEW]);

		group.MapDelete(
				Routes.Invitations.ForTenant.RevokeById,
				RevokeInvitationForTenant.Handle
			)
			.WithName("RevokeInvitationForTenant")
			.WithSummary("Cancel a pending invitation of the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Invitations.REVOKE]);

		group.MapPost(
				Routes.Invitations.ForTenant.ResendById,
				ResendInvitationForTenant.Handle
			)
			.WithName("ResendInvitationForTenant")
			.RequireRateLimiting(ApiRateLimitPolicies.TenantEmailOperation)
			.WithSummary("Resend the e-mail of a pending invitation of the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Invitations.RESEND]);

		return routes;
	}
}
