using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

/// <summary>
/// The one entry check of the own-sessions routes: who is calling, and refuse an impersonating
/// actor (the sessions belong to the real owner, like the password).
/// </summary>
internal static class OwnSessionsCaller {
	public static AppForbiddenHttpResult? Resolve(
		IRequestAuthContext authContext,
		out Guid userId,
		out Guid currentSessionId
	) {
		if (authContext.UserId is not Guid user
			|| authContext.Session?.Id is not Guid session) {
			throw new InvalidOperationException(
				"The own-sessions routes must run behind SessionAuthFilter."
			);
		}

		userId = user;
		currentSessionId = session;

		return authContext.Session.IsImpersonation
			? TypedProblems.Forbidden(
				"Sessions cannot be managed during an impersonation session",
				ResponseKeys.OwnSessionsImpersonationRefused
			)
			: null;
	}
}
