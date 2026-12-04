using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 422 Unprocessable Entity result with ValidationProblemDetails body.
/// Used specifically for validation errors with field-level details.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppValidationProblemHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppValidationProblemHttpResult(ValidationProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status422UnprocessableEntity) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesValidationProblemMetadata());
	}
}
