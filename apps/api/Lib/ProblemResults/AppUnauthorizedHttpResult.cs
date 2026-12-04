using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 401 Unauthorized result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppUnauthorizedHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppUnauthorizedHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status401Unauthorized) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status401Unauthorized));
	}
}
