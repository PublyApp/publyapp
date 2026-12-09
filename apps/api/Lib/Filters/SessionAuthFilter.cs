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

		if (authContext.IsAuthenticated) {
			return await next(context);
		}

		if (
			ApiRateLimitPartitionKeys
				.WasSessionValidationAttempted(httpContext)
		) {
			this._Logger.LogDebug(
				"Session token is invalid or expired"
			);
			return TypedProblems.Unauthorized(
				"Session token is invalid or expired",
				ResponseKeys.Unauthorized
			);
		}

		var sessionService = httpContext.RequestServices.GetRequiredService<ISessionService>();
		var sessionData = await sessionService.GetSessionByToken(sessionToken, httpContext.RequestAborted);

		if (sessionData is null) {
			this._Logger.LogDebug("Session token is invalid or expired");
			return TypedProblems.Unauthorized("Session token is invalid or expired", ResponseKeys.Unauthorized);
		}

		// An impersonation token only works for the tenant it was started for. Checked here, once,
		// for every route behind session authentication (tenant routes, user-level routes, staff).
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

		if (!authContext.IsAuthenticated) {
			this._Logger.LogError("Failed to authenticate user, session has no user attached");
			return TypedProblems.InternalServerError("Failed to authenticate user", ResponseKeys.FailedToAuthenticateUser);
		}

		return await next(context);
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
