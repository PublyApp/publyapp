namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// Base result for an RFC 7807 response carrying <see cref="AppProblemDetails"/>.
/// Owns the single write path (instance, trace id, status code, content type and
/// JSON body); each concrete status type supplies only its status code and its
/// OpenAPI metadata.
/// </summary>
public abstract class AppProblemHttpResult : IResult {
	private readonly AppProblemDetails _ProblemDetails;
	private readonly int _StatusCode;

	protected AppProblemHttpResult(AppProblemDetails problemDetails, int statusCode) {
		this._ProblemDetails = problemDetails;
		this._StatusCode = statusCode;
	}

	public Task ExecuteAsync(HttpContext httpContext) {
		return AppProblemHttpResult.WriteAsync(
			httpContext,
			this._ProblemDetails,
			this._StatusCode
		);
	}

	/// <summary>
	/// Writes a problem response: the request path as <c>instance</c>, the trace id,
	/// the status code, the problem+json content type and the JSON body. Shared by
	/// every status-coded result and by the global exception handler.
	/// </summary>
	internal static async Task WriteAsync(
		HttpContext httpContext,
		AppProblemDetails problemDetails,
		int statusCode
	) {
		problemDetails.Instance ??= httpContext.Request.Path.Value;
		problemDetails.Extensions["traceId"] = httpContext.TraceIdentifier;

		httpContext.Response.StatusCode = statusCode;
		httpContext.Response.ContentType = "application/problem+json";
		// Serialize the RUNTIME type: WriteAsJsonAsync<T> would use the static type and
		// drop ValidationProblemDetails' `errors` object, leaving a 422 with no field errors.
		await httpContext.Response.WriteAsJsonAsync(
			(object)problemDetails,
			options: null,
			contentType: "application/problem+json",
			cancellationToken: httpContext.RequestAborted
		);
	}
}
