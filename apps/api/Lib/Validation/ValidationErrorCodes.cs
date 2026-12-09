using System.Globalization;

using FluentValidation.Results;

using PublyApp.Api.Lib.ProblemResults;

namespace PublyApp.Api.Lib.Validation;

/// <summary>
/// The contract between the API's validators and the clients' translations: one table
/// from a FluentValidation failure to a stable code and its parameters.
/// </summary>
public static class ValidationErrorCodes {
	// Every public constant below is a code the API can emit; each needs an entry in
	// validation.{en,fr}.json (pinned by ValidationErrorCodesSpec).
	public const string Required = "required";
	public const string Email = "email";
	public const string MinLength = "min_length";
	public const string MaxLength = "max_length";
	public const string ExactLength = "exact_length";
	public const string Format = "format";
	public const string GreaterThan = "greater_than";
	public const string GreaterThanOrEqual = "greater_than_or_equal";
	public const string LessThan = "less_than";
	public const string LessThanOrEqual = "less_than_or_equal";
	public const string Between = "between";
	public const string Equal = "equal";
	public const string NotEqual = "not_equal";
	public const string Invalid = "invalid";

	/// <summary>FluentValidation placeholder names the parameters are read from.</summary>
	internal const string MinLengthPlaceholder = "MinLength";
	internal const string MaxLengthPlaceholder = "MaxLength";
	private const string _ComparisonValuePlaceholder = "ComparisonValue";
	private const string _FromPlaceholder = "From";
	private const string _ToPlaceholder = "To";

	// FluentValidation's own ErrorCode (the validator's name) -> our code.
	private static readonly IReadOnlyDictionary<string, string> _CodeByValidator =
		new Dictionary<string, string> {
			["NotNullValidator"] = ValidationErrorCodes.Required,
			["NotEmptyValidator"] = ValidationErrorCodes.Required,
			["EmailValidator"] = ValidationErrorCodes.Email,
			["AspNetCoreCompatibleEmailValidator"] = ValidationErrorCodes.Email,
			["MinimumLengthValidator"] = ValidationErrorCodes.MinLength,
			["MaximumLengthValidator"] = ValidationErrorCodes.MaxLength,
			["ExactLengthValidator"] = ValidationErrorCodes.ExactLength,
			["RegularExpressionValidator"] = ValidationErrorCodes.Format,
			["GreaterThanValidator"] = ValidationErrorCodes.GreaterThan,
			["GreaterThanOrEqualValidator"] = ValidationErrorCodes.GreaterThanOrEqual,
			["LessThanValidator"] = ValidationErrorCodes.LessThan,
			["LessThanOrEqualValidator"] = ValidationErrorCodes.LessThanOrEqual,
			["InclusiveBetweenValidator"] = ValidationErrorCodes.Between,
			["EqualValidator"] = ValidationErrorCodes.Equal,
			["NotEqualValidator"] = ValidationErrorCodes.NotEqual
		};

	// Our code -> (FluentValidation placeholder -> parameter name).
	private static readonly IReadOnlyDictionary<string, (string Placeholder, string Param)[]>
		_ParamsByCode = new Dictionary<string, (string, string)[]> {
			[ValidationErrorCodes.MinLength] = [(ValidationErrorCodes.MinLengthPlaceholder, "min")],
			[ValidationErrorCodes.MaxLength] = [(ValidationErrorCodes.MaxLengthPlaceholder, "max")],
			[ValidationErrorCodes.ExactLength] = [(ValidationErrorCodes.MaxLengthPlaceholder, "length")],
			[ValidationErrorCodes.GreaterThan] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")],
			[ValidationErrorCodes.GreaterThanOrEqual] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")],
			[ValidationErrorCodes.LessThan] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")],
			[ValidationErrorCodes.LessThanOrEqual] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")],
			[ValidationErrorCodes.Between] = [(ValidationErrorCodes._FromPlaceholder, "min"), (ValidationErrorCodes._ToPlaceholder, "max")],
			[ValidationErrorCodes.Equal] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")],
			[ValidationErrorCodes.NotEqual] = [(ValidationErrorCodes._ComparisonValuePlaceholder, "value")]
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
