using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Services;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// Authenticates the user by validating the session token.
/// Requires CheckSessionHeaderFilter to run first.
/// Sets UserId in AuthContext after successful authentication.
/// </summary>
public class SessionAuthFilter : IEndpointFilter {
	private readonly ILogger<SessionAuthFilter> _Logger;

	public SessionAuthFilter(ILogger<SessionAuthFilter> logger) {
		this._Logger = logger;
	}

	public async ValueTask<object?> InvokeAsync(
		EndpointFilterInvocationContext context,
		EndpointFilterDelegate next
	) {
		var httpContext = context.HttpContext;
		var authContext = httpContext.RequestServices.GetRequiredService<IRequestAuthContext>();
		var env = AppEnvironment.Instance;

		// Get session token (should be set by CheckSessionHeaderFilter)
		var sessionToken = CheckRequiredHeaderFilter.ResolveValue(
			httpContext, authContext, env.SESSION_TOKEN_HEADER_KEY, auth => auth.SessionToken
		);

		if (string.IsNullOrEmpty(sessionToken)) {
			this._Logger.LogDebug("Session token is missing in request");
			return TypedProblems.Unauthorized("Session token is missing", ResponseKeys.Unauthorized);
		}

		// The rate-limit middleware may already have loaded the session: reuse it, never read twice.
		var sessionData = ApiRateLimitPartitionKeys.GetValidatedSessionData(httpContext)
			?? await SessionAuthFilter._LoadSessionUnlessAlreadyRefusedAsync(httpContext, sessionToken);

		if (sessionData is null) {
			this._Logger.LogDebug("Session token is invalid or expired");
			return TypedProblems.Unauthorized("Session token is invalid or expired", ResponseKeys.Unauthorized);
		}

		// An impersonation token only works for the tenant it was started for. Decided here, once,
		// whoever authenticated the request (this filter or the rate-limit middleware), for every
		// route behind session authentication (tenant routes, user-level routes, staff).
		var requestedTenantId = CheckRequiredHeaderFilter.ResolveValue(
			httpContext, authContext, env.TENANT_ID_HEADER_KEY, auth => auth.TenantId
		);
		if (!sessionData.Session.IsUsableForTenant(requestedTenantId)) {
			this._Logger.LogDebug("Impersonation session used outside its tenant");
			return TypedProblems.Forbidden(
				"User does not have access to this tenant",
				ResponseKeys.Forbidden
			);
		}

		// Attach userId for downstream filters/handlers
		authContext.SessionToken = sessionToken;
		authContext.UserId = sessionData.User.Id;
		authContext.ImpersonatedTenantId = sessionData.Session.IsImpersonation
			? sessionData.Session.ImpersonatedTenantId
			: null;

		if (!authContext.IsAuthenticated) {
			this._Logger.LogError("Failed to authenticate user, session has no user attached");
			return TypedProblems.InternalServerError("Failed to authenticate user", ResponseKeys.FailedToAuthenticateUser);
		}

		return await next(context);
	}

	// The middleware already tried this token and found nothing: do not read it a second time.
	private static async Task<SessionData?> _LoadSessionUnlessAlreadyRefusedAsync(
		HttpContext httpContext,
		string sessionToken
	) {
		if (ApiRateLimitPartitionKeys.WasSessionValidationAttempted(httpContext)) {
			return null;
		}

		var sessionService = httpContext.RequestServices.GetRequiredService<ISessionService>();
		return await sessionService.GetSessionByToken(sessionToken, httpContext.RequestAborted);
	}
}

/// <summary>
/// Extension methods for applying SessionAuthFilter to route groups and individual routes.
/// </summary>
public static class SessionAuthFilterExtensions {
	/// <summary>
	/// Adds SessionAuthFilter to the route group.
	/// Authenticates the user via session token.
	/// Requires CheckSessionHeaderFilter to be applied first.
	/// </summary>
	public static RouteGroupBuilder WithSessionAuthentication(this RouteGroupBuilder builder) {
		return builder
			.AddEndpointFilter<SessionAuthFilter>()
			.ProducesAppProblem(
				StatusCodes.Status401Unauthorized,
				StatusCodes.Status403Forbidden,
				StatusCodes.Status500InternalServerError
			);
	}

	/// <summary>
	/// Adds SessionAuthFilter to the route handler.
	/// Authenticates the user via session token.
	/// Requires CheckSessionHeaderFilter to be applied first.
	/// </summary>
	public static RouteHandlerBuilder WithSessionAuthentication(this RouteHandlerBuilder builder) {
		return builder
			.AddEndpointFilter<SessionAuthFilter>()
			.Produces<AppProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")
			.Produces<AppProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")
			.Produces<AppProblemDetails>(StatusCodes.Status500InternalServerError, "application/problem+json");
	}
}
