using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 404 Not Found result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppNotFoundHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppNotFoundHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status404NotFound) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status404NotFound));
	}
}
