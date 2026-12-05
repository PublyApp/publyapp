using PublyApp.Api.Lib.ProblemResults;

namespace PublyApp.Api.Lib.Filters;

/// <summary>Endpoint filter skeleton for a required request header.</summary>
public abstract class CheckRequiredHeaderFilter : IEndpointFilter {
	protected abstract string HeaderName { get; }

	protected abstract string? ReadAuthContext(IRequestAuthContext authContext);

	protected abstract void WriteAuthContext(IRequestAuthContext authContext, string value);

	protected abstract AppProblemHttpResult MissingValueProblem();

	public async ValueTask<object?> InvokeAsync(
		EndpointFilterInvocationContext context,
		EndpointFilterDelegate next
	) {
		var httpContext = context.HttpContext;
		var authContext = httpContext.RequestServices.GetRequiredService<IRequestAuthContext>();

		var value = CheckRequiredHeaderFilter.ResolveValue(
			httpContext, authContext, this.HeaderName, this.ReadAuthContext
		);

		if (string.IsNullOrEmpty(value)) {
			return this.MissingValueProblem();
		}

		this.WriteAuthContext(authContext, value);

		return await next(context);
	}

	/// <summary>Auth-context value first, then the request header.</summary>
	internal static string? ResolveValue(
		HttpContext httpContext, IRequestAuthContext authContext, string headerName,
		Func<IRequestAuthContext, string?> readAuthContext
	) {
		return readAuthContext(authContext)
			?? httpContext.Request.Headers[headerName].FirstOrDefault();
	}
}
