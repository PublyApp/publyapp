using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Account.Handlers.Tenant;

namespace PublyApp.Api.Modules.Account.Endpoints;

public static class AccountEndpointsForTenant {
	public static IEndpointRouteBuilder MapAccountEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Account.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Account");

		group.MapGet(
			Routes.Account.ForTenant.Profile,
			GetAccountProfileForTenant.Handle
		)
			.WithName("GetAccountProfileForTenant")
			.WithSummary("Get the signed-in user's tenant-scoped profile");

		group.MapPatch(
			Routes.Account.ForTenant.UpdateProfile,
			UpdateAccountProfileForTenant.Handle
		)
			.WithName("UpdateAccountProfileForTenant")
			.WithSummary("Update the signed-in user's tenant-scoped profile")
			.WithReqBodyValidation<UpdateAccountProfileBody>();

		// Credential attempts get their own per-user bucket (stricter than the group
		// default): the current password is checked here.
		group.MapPost(
			Routes.Account.ForTenant.ChangePassword,
			ChangeOwnPasswordForTenant.Handle
		)
			.WithName("ChangeOwnPasswordForTenant")
			.WithSummary(
				"Change the signed-in user's password and sign out their other sessions"
			)
			.RequireRateLimiting(ApiRateLimitPolicies.CredentialChange)
			.WithReqBodyValidation<ChangeOwnPasswordBody>();

		group.MapGet(
			Routes.Account.ForTenant.Sessions,
			ListOwnSessionsForTenant.Handle
		)
			.WithName("ListOwnSessionsForTenant")
			.WithSummary("List the signed-in user's own live sessions");

		group.MapDelete(
			Routes.Account.ForTenant.SessionById,
			CloseOwnSessionForTenant.Handle
		)
			.WithName("CloseOwnSessionForTenant")
			.WithSummary("Close one of the signed-in user's other sessions");

		group.MapPost(
			Routes.Account.ForTenant.RevokeOtherSessions,
			CloseOtherSessionsForTenant.Handle
		)
			.WithName("CloseOtherSessionsForTenant")
			.WithSummary("Close every session of the signed-in user except the current one");

		return routes;
	}
}
