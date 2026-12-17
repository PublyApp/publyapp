using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 500 Internal Server Error result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppInternalServerErrorHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppInternalServerErrorHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status500InternalServerError) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status500InternalServerError));
	}
}
