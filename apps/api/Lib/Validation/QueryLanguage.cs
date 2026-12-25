namespace PublyApp.Api.Lib.Validation;

/// <summary>
/// The one rule for a `language` query parameter: absent or empty means "not given",
/// otherwise it must be a supported language (case-insensitive).
/// </summary>
public static class QueryLanguage {
	/// <summary>The supported language (canonical casing), or null when absent, empty or unsupported.</summary>
	public static string? Parse(string? value) {
		if (string.IsNullOrEmpty(value)) {
			return null;
		}

		return SupportedLanguage.All.FirstOrDefault(
			l => string.Equals(l, value, StringComparison.OrdinalIgnoreCase)
		);
	}

	/// <summary>The language to use: English when absent or empty; throws on an unsupported value (the validator rejects it first).</summary>
	public static string ResolveOrEnglish(string? value) {
		if (string.IsNullOrEmpty(value)) {
			return SupportedLanguage.English;
		}

		var language = QueryLanguage.Parse(value);
		if (language is null) {
			throw new ArgumentException($"Invalid language: {value}");
		}

		return language;
	}

	public static bool BeSupportedOrAbsent(string? value) {
		return string.IsNullOrEmpty(value) || QueryLanguage.Parse(value) is not null;
	}

	public static string Message {
		get {
			return "Language must be one of the following: "
				+ string.Join(", ", SupportedLanguage.All);
		}
	}
}
