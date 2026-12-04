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
}
