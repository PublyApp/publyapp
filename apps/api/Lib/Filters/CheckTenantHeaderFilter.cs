using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// Validates that the tenant ID header (configured in AppEnvironment.TENANT_ID_HEADER_KEY) is present in the request.
/// Sets the tenant ID in TenantContext if present.
/// </summary>
public class CheckTenantHeaderFilter : CheckRequiredHeaderFilter {
	protected override string HeaderName {
		get { return AppEnvironment.Instance.TENANT_ID_HEADER_KEY; }
	}

	protected override string? ReadAuthContext(IRequestAuthContext authContext) {
		return authContext.TenantId;
	}

	protected override void WriteAuthContext(
		IRequestAuthContext authContext,
		string value
	) {
		authContext.TenantId = value;
	}

	protected override AppProblemHttpResult MissingValueProblem() {
		return TypedProblems.BadRequest(
			"Tenant ID is missing",
			ResponseKeys.TenantIdRequired
		);
	}
}

/// <summary>
/// Extension methods for applying CheckTenantHeaderFilter to route groups and individual routes.
/// </summary>
public static class CheckTenantHeaderFilterExtensions {
	/// <summary>
	/// Adds CheckTenantHeaderFilter to the route group.
	/// Validates that the tenant ID header is present.
	/// </summary>
	public static RouteGroupBuilder WithCheckTenantHeader(this RouteGroupBuilder builder) {
		return builder
			.AddEndpointFilter<CheckTenantHeaderFilter>()
			.ProducesAppProblem(StatusCodes.Status400BadRequest);
	}

	/// <summary>
	/// Adds CheckTenantHeaderFilter to the route handler.
	/// Validates that the tenant ID header is present.
	/// </summary>
	public static RouteHandlerBuilder WithCheckTenantHeader(this RouteHandlerBuilder builder) {
		return builder
			.AddEndpointFilter<CheckTenantHeaderFilter>()
			.Produces<AppProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json");
	}
}
