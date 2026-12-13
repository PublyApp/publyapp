using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 400 Bad Request result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppBadRequestHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppBadRequestHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status400BadRequest) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status400BadRequest));
	}
}
