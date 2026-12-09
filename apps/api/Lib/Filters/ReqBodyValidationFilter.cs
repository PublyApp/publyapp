using FluentValidation;

using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Lib.Filters;

public class ReqBodyValidationFilter<TRequest> : IEndpointFilter {
	private readonly IValidator<TRequest> _Validator;

	public ReqBodyValidationFilter(IValidator<TRequest> validator) {
		this._Validator = validator;
	}

	public async ValueTask<object?> InvokeAsync(
		EndpointFilterInvocationContext context,
		EndpointFilterDelegate next
	) {
		// Find the argument that matches TRequest (skip route/query/service args)
		var (found, idx) = context.Arguments
			.Select((arg, i) => (arg, i))
			.FirstOrDefault(x => x.arg is TRequest);

		if (found is null) {
			// No matching body argument -> fail validation
			return TypedProblems.ValidationProblem(
				"Request body is required",
				ResponseKeys.RequestBodyValidationFailed,
				new Dictionary<string, string[]> {
					{ "body", ["Request body is required"] }
				}
			);
		}

		var request = context.GetArgument<TRequest>(idx);
		var result = await this._Validator.ValidateAsync(
			request,
			context.HttpContext.RequestAborted
		);

		if (!result.IsValid) {
			var report = ValidationFailureReport.From(result.Errors);
			return TypedProblems.ValidationProblem(
				"Request body validation failed",
				ResponseKeys.RequestBodyValidationFailed,
				report.Errors,
				errorCodes: report.Codes
			);
		}

		return await next(context);
	}
}

public static class ReqBodyValidationFilterExtensions {
	public static RouteHandlerBuilder WithReqBodyValidation<TRequest>(this RouteHandlerBuilder builder) {
		return builder
			.AddEndpointFilter<ReqBodyValidationFilter<TRequest>>()
			.ProducesValidationProblem();
	}
}
