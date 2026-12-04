using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 413 Payload Too Large result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppPayloadTooLargeHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppPayloadTooLargeHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status413PayloadTooLarge) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status413PayloadTooLarge));
	}
}
