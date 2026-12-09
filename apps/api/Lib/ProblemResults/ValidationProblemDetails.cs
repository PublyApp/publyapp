using System.Text.Json.Serialization;

using PublyApp.Api.Localization;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// A ProblemDetails extension for validation errors.
/// Includes field-level errors in addition to the translation key.
/// Complies with RFC 7807 while supporting validation error details.
/// </summary>
public class ValidationProblemDetails : AppProblemDetails {
	/// <summary>
	/// Dictionary of field names to error messages.
	/// Serialized as "errors" in the JSON response.
	/// </summary>
	[JsonPropertyName("errors")]
	public IDictionary<string, string[]> Errors { get; set; } = new Dictionary<string, string[]>();

	/// <summary>
	/// The same fields as the errors member, one entry per message in the same order:
	/// a stable code and its parameters for the client to translate.
	/// Serialized as "errorCodes"; empty when the failure carries no codes.
	/// </summary>
	[JsonPropertyName("errorCodes")]
	public IDictionary<string, ValidationErrorCode[]> ErrorCodes { get; set; }
		= new Dictionary<string, ValidationErrorCode[]>();

	/// <summary>
	/// Creates a ValidationProblemDetails with the specified values
	/// </summary>
	/// <param name="detail">Detailed explanation (e.g., "Request body validation failed")</param>
	/// <param name="translationKey">Translation key for frontend i18n</param>
	/// <param name="errors">Dictionary of field names to error messages</param>
	/// <param name="errorCodes">Dictionary of field names to error codes (optional)</param>
	public static ValidationProblemDetails Create(
		string detail,
		TranslationKey translationKey,
		IDictionary<string, string[]> errors,
		IDictionary<string, ValidationErrorCode[]>? errorCodes = null
	) {
		return new() {
			Status = StatusCodes.Status422UnprocessableEntity,
			Title = "Validation Failed",
			Detail = detail,
			TranslationKey = translationKey.Value,
			Type = "https://httpstatuses.com/422",
			Errors = errors,
			ErrorCodes = errorCodes ?? new Dictionary<string, ValidationErrorCode[]>()
		};
	}
}
