using System.Reflection;

using Microsoft.AspNetCore.Http.Metadata;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A 409 Conflict result with AppProblemDetails body.
/// Auto-documents in OpenAPI via IEndpointMetadataProvider.
/// </summary>
public sealed class AppConflictHttpResult : AppProblemHttpResult, IEndpointMetadataProvider {
	internal AppConflictHttpResult(AppProblemDetails problemDetails)
		: base(problemDetails, StatusCodes.Status409Conflict) {
	}

	/// <summary>
	/// Provides OpenAPI metadata for this result type
	/// </summary>
	public static void PopulateMetadata(MethodInfo method, EndpointBuilder builder) {
		builder.Metadata.Add(new ProducesAppProblemMetadata(StatusCodes.Status409Conflict));
	}
}
