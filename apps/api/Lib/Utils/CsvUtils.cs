namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// Shared CSV cell formatting for the staff exports: neutralizes formula injection,
/// then quotes cells containing a delimiter, quote or line break (RFC 4180).
/// </summary>
public static class CsvUtils {
	public static string EscapeCell(string value) {
		// Prefix a formula trigger even behind leading whitespace/control chars.
		if (CsvUtils._StartsWithFormulaTrigger(value)) {
			value = "'" + value;
		}

		if (value.Contains('"')
			|| value.Contains(',')
			|| value.Contains('\n')
			|| value.Contains('\r')
		) {
			return "\"" + value.Replace("\"", "\"\"") + "\"";
		}
		return value;
	}

	private static bool _StartsWithFormulaTrigger(string value) {
		foreach (var c in value) {
			if (c is '=' or '+' or '-' or '@') {
				return true;
			}
			if (!char.IsWhiteSpace(c) && !char.IsControl(c)) {
				return false;
			}
		}
		return false;
	}
}
