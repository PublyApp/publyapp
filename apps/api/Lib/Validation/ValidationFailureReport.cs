using FluentValidation.Results;

using PublyApp.Api.Lib.ProblemResults;

namespace PublyApp.Api.Lib.Validation;

/// <summary>
/// The two parallel views of one failed validation, keyed by the same field names:
/// <see cref="Errors"/> (English messages, kept for compatibility) and
/// <see cref="Codes"/> (the stable code and parameters, same order per field).
/// </summary>
public sealed record ValidationFailureReport(
	Dictionary<string, string[]> Errors,
	Dictionary<string, ValidationErrorCode[]> Codes
) {
	/// <param name="failures">The validator's failures.</param>
	/// <param name="mapKey">Renames a failure's property name to its wire key; null keeps it.</param>
	public static ValidationFailureReport From(
		IEnumerable<ValidationFailure> failures,
		Func<string, string>? mapKey = null
	) {
		var groups = failures
			.GroupBy(failure => mapKey is null ? failure.PropertyName : mapKey(failure.PropertyName))
			.ToList();

		return new ValidationFailureReport(
			groups.ToDictionary(g => g.Key, g => g.Select(f => f.ErrorMessage).ToArray()),
			groups.ToDictionary(g => g.Key, g => g.Select(ValidationErrorCodes.From).ToArray())
		);
	}
}
