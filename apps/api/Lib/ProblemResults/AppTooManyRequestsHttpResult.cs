using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 429 Too Many Requests result with an AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppTooManyRequestsHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppTooManyRequestsHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status429TooManyRequests) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status429TooManyRequests));
	}
}
