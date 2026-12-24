namespace PublyApp.Api.Lib.Extensions;

public static class StringExtensions {
	/// <summary>
	/// Trims the value and maps null, empty and whitespace-only input to null, so
	/// "cleared" and "omitted" share one representation. Internal whitespace is
	/// preserved.
	/// </summary>
	public static string? ToTrimmedOrNull(this string? value) {
		if (value is null) {
			return null;
		}

		var trimmed = value.Trim();
		return trimmed.Length == 0 ? null : trimmed;
	}

	/// <summary>
	/// The one stored and compared form of an e-mail address: no spaces around, lowercase.
	/// </summary>
	public static string ToCleanEmailAddress(this string value) {
		return value.Trim().ToLowerInvariant();
	}

	/// <summary>
	/// True when the value is a bare e-mail address; spaces around are allowed, a display
	/// name (<c>Jane &lt;jane@example.com&gt;</c>) is not. Guards the mail parser so a
	/// malformed payload reads as "invalid", never as a thrown 500.
	/// </summary>
	public static bool IsValidEmailAddress(this string? value) {
		if (string.IsNullOrWhiteSpace(value)) {
			return false;
		}

		try {
			return System.Net.Mail.MailAddress.TryCreate(value, out var parsed)
				&& parsed.Address == value.Trim();
		} catch {
			return false;
		}
	}
}
