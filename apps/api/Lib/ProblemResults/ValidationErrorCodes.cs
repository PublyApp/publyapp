using System.Globalization;

using FluentValidation.Results;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// The contract between the API's validators and the clients' translations: one table
/// from a FluentValidation failure to a stable code and its parameters.
/// </summary>
public static class ValidationErrorCodes {
	public const string Required = "required";
	public const string Email = "email";
	public const string MinLength = "min_length";
	public const string MaxLength = "max_length";
	public const string Invalid = "invalid";

	/// <summary>FluentValidation placeholder names the parameters are read from.</summary>
	public const string MinLengthPlaceholder = "MinLength";
	public const string MaxLengthPlaceholder = "MaxLength";

	// FluentValidation's own ErrorCode (the validator's name) -> our code.
	private static readonly IReadOnlyDictionary<string, string> _CodeByValidator =
		new Dictionary<string, string> {
			["NotNullValidator"] = ValidationErrorCodes.Required,
			["NotEmptyValidator"] = ValidationErrorCodes.Required,
			["EmailValidator"] = ValidationErrorCodes.Email,
			["AspNetCoreCompatibleEmailValidator"] = ValidationErrorCodes.Email,
			["MinimumLengthValidator"] = ValidationErrorCodes.MinLength,
			["MaximumLengthValidator"] = ValidationErrorCodes.MaxLength,
			["ExactLengthValidator"] = "exact_length",
			["RegularExpressionValidator"] = "format",
			["GreaterThanValidator"] = "greater_than",
			["GreaterThanOrEqualValidator"] = "greater_than_or_equal",
			["LessThanValidator"] = "less_than",
			["LessThanOrEqualValidator"] = "less_than_or_equal",
			["InclusiveBetweenValidator"] = "between",
			["EqualValidator"] = "equal",
			["NotEqualValidator"] = "not_equal"
		};

	// Our code -> (FluentValidation placeholder -> parameter name).
	private static readonly IReadOnlyDictionary<string, (string Placeholder, string Param)[]>
		_ParamsByCode = new Dictionary<string, (string, string)[]> {
			[ValidationErrorCodes.MinLength] = [(ValidationErrorCodes.MinLengthPlaceholder, "min")],
			[ValidationErrorCodes.MaxLength] = [(ValidationErrorCodes.MaxLengthPlaceholder, "max")],
			["exact_length"] = [(ValidationErrorCodes.MaxLengthPlaceholder, "length")],
			["greater_than"] = [("ComparisonValue", "value")],
			["greater_than_or_equal"] = [("ComparisonValue", "value")],
			["less_than"] = [("ComparisonValue", "value")],
			["less_than_or_equal"] = [("ComparisonValue", "value")],
			["between"] = [("From", "min"), ("To", "max")],
			["equal"] = [("ComparisonValue", "value")],
			["not_equal"] = [("ComparisonValue", "value")]
		};

	/// <summary>
	/// A built-in validator maps through the table; a rule with an explicit
	/// <c>WithErrorCode</c> keeps its code; anything else (a bare predicate with only a
	/// message) is <see cref="Invalid"/> until its rule gets a code of its own.
	/// </summary>
	public static ValidationErrorCode From(ValidationFailure failure) {
		var native = failure.ErrorCode;
		var code = ValidationErrorCodes._ResolveCode(native);
		var parameters = new Dictionary<string, string>();

		if (ValidationErrorCodes._ParamsByCode.TryGetValue(code, out var map)) {
			foreach (var (placeholder, param) in map) {
				if (failure.FormattedMessagePlaceholderValues.TryGetValue(placeholder, out var value)) {
					parameters[param] = Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty;
				}
			}
		}

		return new ValidationErrorCode(code, parameters);
	}

	private static string _ResolveCode(string? native) {
		if (string.IsNullOrEmpty(native)) {
			return ValidationErrorCodes.Invalid;
		}
		if (ValidationErrorCodes._CodeByValidator.TryGetValue(native, out var mapped)) {
			return mapped;
		}
		return native.EndsWith("Validator", StringComparison.Ordinal)
			? ValidationErrorCodes.Invalid
			: native;
	}
}
