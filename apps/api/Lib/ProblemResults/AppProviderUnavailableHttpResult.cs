using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 503 Service Unavailable result with AppProblemDetails body, reserved for a
/// downstream provider being unreachable (transient outage — safe to retry).
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppProviderUnavailableHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppProviderUnavailableHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status503ServiceUnavailable) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status503ServiceUnavailable));
	}
}
