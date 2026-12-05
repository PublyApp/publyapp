using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// Validates that the X-Session-Token header is present in the request.
/// Sets the session token in AuthContext if present.
/// </summary>
public class CheckSessionHeaderFilter : CheckRequiredHeaderFilter {
	protected override string HeaderName {
		get { return AppEnvironment.Instance.SESSION_TOKEN_HEADER_KEY; }
	}

	protected override string? ReadAuthContext(IRequestAuthContext authContext) {
		return authContext.SessionToken;
	}

	protected override void WriteAuthContext(
		IRequestAuthContext authContext,
		string value
	) {
		authContext.SessionToken = value;
	}

	protected override AppProblemHttpResult MissingValueProblem() {
		return TypedProblems.Unauthorized(
			"Session token is missing",
			ResponseKeys.Unauthorized
		);
	}
}

/// <summary>
/// Extension methods for applying CheckSessionHeaderFilter to route groups and individual routes.
/// </summary>
public static class CheckSessionHeaderFilterExtensions {
	/// <summary>
	/// Adds CheckSessionHeaderFilter to the route group.
	/// Validates that X-Session-Token header is present.
	/// </summary>
	public static RouteGroupBuilder WithCheckSessionHeader(this RouteGroupBuilder builder) {
		return builder
			.AddEndpointFilter<CheckSessionHeaderFilter>()
			.ProducesAppProblem(StatusCodes.Status401Unauthorized);
	}

	/// <summary>
	/// Adds CheckSessionHeaderFilter to the route handler.
	/// Validates that X-Session-Token header is present.
	/// </summary>
	public static RouteHandlerBuilder WithCheckSessionHeader(this RouteHandlerBuilder builder) {
		return builder
			.AddEndpointFilter<CheckSessionHeaderFilter>()
			.Produces<AppProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json");
	}
}
