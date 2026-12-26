using System.Text.Json;

using FluentValidation;

using PublyApp.Api.Lib.Extensions;

namespace PublyApp.Api.Lib.Validation;

public static class BulkEmailValidation {
	public static Dictionary<string, int> NewOccurrences() {
		return new(StringComparer.OrdinalIgnoreCase);
	}

	public static void ValidateItemEmail<TBody>(
		ValidationContext<TBody> context,
		JsonElement item,
		string fieldPath,
		string blankMessage,
		string nonStringMessage,
		Dictionary<string, int> occurrences
	) {
		if (!item.TryGetProperty("email", out var emailElement)) {
			context.AddFailure(fieldPath, "Email is required");
			return;
		}
		if (emailElement.ValueKind != JsonValueKind.String) {
			context.AddFailure(fieldPath, nonStringMessage);
			return;
		}
		var email = emailElement.GetString();
		if (string.IsNullOrWhiteSpace(email)) {
			context.AddFailure(fieldPath, blankMessage);
			return;
		}
		if (!email.IsStorableEmailAddress()) {
			context.AddFailure(fieldPath, "Invalid email format");
			return;
		}
		// The dictionary ignores case, so the message can keep the spelling that was typed.
		email = email.Trim();
		occurrences[email] = occurrences.GetValueOrDefault(email) + 1;
	}

	public static void ValidateNoDuplicateEmails<TBody>(
		ValidationContext<TBody> context,
		string propertyName,
		string messagePrefix,
		Dictionary<string, int> occurrences
	) {
		var duplicates = occurrences.Where(pair => pair.Value > 1)
			.Select(pair => pair.Key)
			.ToList();

		if (duplicates.Count > 0) {
			context.AddFailure(propertyName, $"{messagePrefix}{string.Join(", ", duplicates)}");
		}
	}
}
