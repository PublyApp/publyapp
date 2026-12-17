using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 403 Forbidden result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppForbiddenHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppForbiddenHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status403Forbidden) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status403Forbidden));
	}
}
