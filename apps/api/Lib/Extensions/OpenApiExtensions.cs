using Microsoft.OpenApi;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.RateLimiting;

using Scalar.AspNetCore;

namespace PublyApp.Api.Lib.Extensions;

public static class OpenApiExtensions {
	/// <summary>
	/// Registers the API contract's OpenAPI document: version, schema fix and the
	/// deterministic-output normalizer. Shared by the running host and the
	/// <c>openapi:generate</c> command so the committed document cannot drift from the
	/// runtime document.
	/// </summary>
	public static IServiceCollection AddAppOpenApi(this IServiceCollection services) {
		services.AddOpenApi(options => {
			// .NET 11 defaults to OpenAPI 3.2. Pin 3.1 (#2325): the Kiota client is generated
			// from the 3.1 document, and 3.2 output would change it for no API reason.
			options.OpenApiVersion = OpenApiSpecVersion.OpenApi3_1;
			// The OpenAPI generator still emits ["integer", "string"] union types for
			// numeric properties (present since .NET 10, still present in .NET 11,
			// checked 2026-12-05). Kiota turns those into UntypedNode.
			options.AddSchemaTransformer((schema, context, cancellationToken) => {
				if (schema.Type.HasValue) {
					var schemaType = schema.Type.Value;

					if (
						schemaType.HasFlag(JsonSchemaType.Integer)
						&& schemaType.HasFlag(JsonSchemaType.String)
					) {
						schema.Type = JsonSchemaType.Integer;
					} else if (
						schemaType.HasFlag(JsonSchemaType.Number)
						&& schemaType.HasFlag(JsonSchemaType.String)
					) {
						schema.Type = JsonSchemaType.Number;
					}
				}
				return Task.CompletedTask;
			});
			options.AddDocumentTransformer<OpenApiDocumentNormalizer>();
		});

		return services;
	}

	/// <summary>
	/// Configures OpenAPI documentation for development environment
	/// </summary>
	/// <param name="app">The web application</param>
	/// <returns>The web application for method chaining</returns>
	public static WebApplication UseOpenApi(this WebApplication app) {
		if (app.Environment.IsDevelopment()) {
			// /openapi/{documentName}.json
			app.MapOpenApi()
				.WithGlobalRateLimitOnly();
			app.MapScalarApiReference(options => {
				options.EnabledTargets = [
					ScalarTarget.Shell,
					ScalarTarget.JavaScript,
					ScalarTarget.CSharp,
				];
				options.EnabledClients = [
					// shell
					ScalarClient.Curl,
					// javascript
					ScalarClient.Axios,
					ScalarClient.Fetch,
					// csharp
					ScalarClient.HttpClient,
				];
			}).WithGlobalRateLimitOnly();
		}

		return app;
	}

	/// <summary>
	/// Adds one or more RFC 7807 ProblemDetails responses to the OpenAPI documentation.
	/// Use this to document error responses from filters (e.g., auth filters).
	/// Handler return types that include AppForbiddenHttpResult, AppNotFoundHttpResult, etc. are auto-documented.
	/// Usage: builder.ProducesAppProblem(StatusCodes.Status401Unauthorized, StatusCodes.Status500InternalServerError);
	/// </summary>
	public static RouteHandlerBuilder ProducesAppProblem(this RouteHandlerBuilder builder, params int[] statusCodes) {
		if (statusCodes is null || statusCodes.Length == 0) {
			return builder;
		}

		foreach (var statusCode in statusCodes) {
			builder = builder.Produces<AppProblemDetails>(statusCode, "application/problem+json");
		}
		return builder;
	}

	/// <summary>
	/// Adds one or more RFC 7807 ProblemDetails responses to the OpenAPI documentation for route groups.
	/// Use this to document error responses from group-level filters (e.g., auth middleware).
	/// Usage: group.ProducesAppProblem(StatusCodes.Status401Unauthorized, StatusCodes.Status403Forbidden);
	/// </summary>
	public static RouteGroupBuilder ProducesAppProblem(this RouteGroupBuilder builder, params int[] statusCodes) {
		if (statusCodes is null || statusCodes.Length == 0) {
			return builder;
		}

		foreach (var statusCode in statusCodes) {
			builder = builder.WithMetadata(new ProducesAppProblemMetadata(statusCode));
		}
		return builder;
	}

	/// <summary>
	/// Adds ValidationProblemDetails (422) response to the OpenAPI documentation.
	/// Use this for validation filters to document the response with the errors dictionary.
	/// </summary>
	public static RouteHandlerBuilder ProducesValidationProblem(this RouteHandlerBuilder builder) {
		return builder.WithMetadata(new ProducesValidationProblemMetadata());
	}
}
