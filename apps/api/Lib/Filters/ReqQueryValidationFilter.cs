using System.Reflection;
using System.Runtime.CompilerServices;

using FluentValidation;
using FluentValidation.Results;

using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Lib.Filters;

public class ReqQueryValidationFilter<TRequest> : IEndpointFilter where TRequest : class {
	private readonly IValidator<TRequest> _Validator;
	private static readonly Lazy<IReadOnlyDictionary<string, string>>
		_QueryParameterNames =
			new(ReqQueryValidationFilter<TRequest>._BuildQueryParameterNames);

	public ReqQueryValidationFilter(IValidator<TRequest> validator) {
		this._Validator = validator;
	}

	public async ValueTask<object?> InvokeAsync(
		EndpointFilterInvocationContext context,
		EndpointFilterDelegate next
	) {
		// Find the query-bound argument that matches TRequest
		var (found, idx) = context.Arguments
			.Select((arg, i) => (arg, i))
			.FirstOrDefault(x => x.arg is TRequest);

		// No matching query argument -> fail validation
		if (found is null) {
			var empty = (TRequest)RuntimeHelpers.GetUninitializedObject(typeof(TRequest));
			var resultDefault = await this._Validator.ValidateAsync(
				empty,
				context.HttpContext.RequestAborted
			);

			if (!resultDefault.IsValid) {
				return ReqQueryValidationFilter<TRequest>._QueryProblem(resultDefault);
			}

			return await next(context);
		}

		// Get the query parameters and bind them to the request model
		var request = context.GetArgument<TRequest>(idx);
		var result = await this._Validator.ValidateAsync(request, context.HttpContext.RequestAborted);

		if (!result.IsValid) {
			return ReqQueryValidationFilter<TRequest>._QueryProblem(result);
		}

		return await next(context);
	}

	// FluentValidation reports RuleFor property names, while Custom failures may
	// already use wire keys. Known FromQuery names map to their RFC 7807 error key
	// and explicit keys stay unchanged.
	private static AppValidationProblemHttpResult _QueryProblem(ValidationResult result) {
		var report = ValidationFailureReport.From(
			result.Errors,
			ReqQueryValidationFilter<TRequest>._MapPropertyName
		);
		return TypedProblems.ValidationProblem(
			"Query parameters validation failed",
			ResponseKeys.QueryParametersValidationFailed,
			report.Errors,
			errorCodes: report.Codes
		);
	}

	private static string _MapPropertyName(string propertyName) {
		if (ReqQueryValidationFilter<TRequest>._QueryParameterNames.Value.TryGetValue(
			propertyName,
			out var queryName
		)) {
			return queryName;
		}

		return propertyName;
	}

	private static IReadOnlyDictionary<string, string>
		_BuildQueryParameterNames() {
		var names = new Dictionary<string, string>();

		foreach (var property in typeof(TRequest)
			.GetProperties(
				BindingFlags.Public
				| BindingFlags.Instance
			)) {
			var queryName = property
				.GetCustomAttribute<FromQueryAttribute>()
				?.Name;

			if (string.IsNullOrWhiteSpace(queryName)) {
				continue;
			}

			names[property.Name] = queryName;
		}

		return names;
	}
}

public static class ReqQueryValidationFilterExtensions {
	public static RouteHandlerBuilder WithReqQueryValidation<TRequest>(
		this RouteHandlerBuilder builder
	) where TRequest : class {
		return builder
			.AddEndpointFilter<ReqQueryValidationFilter<TRequest>>()
			.ProducesValidationProblem();
	}
}
