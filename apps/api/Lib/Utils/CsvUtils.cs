using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// The one CSV row writer for the staff exports: the separator follows the
/// viewer's language, cells that start like a formula are neutralized, and cells
/// holding a comma, semicolon, quote or line break are quoted (RFC 4180).
/// </summary>
public static class CsvUtils {
	/// <summary>French spreadsheets read ';' as the column separator; everyone else ','.</summary>
	public static char SeparatorFor(string? language) {
		return QueryLanguage.Parse(language) == SupportedLanguage.French ? ';' : ',';
	}

	public static string FormatRow(char separator, params string[] cells) {
		return string.Join(separator, cells.Select(CsvUtils._EscapeCell));
	}

	private static string _EscapeCell(string value) {
		// Prefix a formula trigger even behind leading whitespace/control chars.
		if (CsvUtils._StartsWithFormulaTrigger(value)) {
			value = "'" + value;
		}

		if (value.AsSpan().IndexOfAny("\",;\r\n") >= 0) {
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
