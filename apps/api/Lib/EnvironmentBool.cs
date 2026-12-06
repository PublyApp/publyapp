namespace PublyApp.Api.Lib;

/// <summary>
/// One spelling contract for the boolean environment flags the runtime configuration,
/// the command opt-ins and the test-only provider switches all read: <c>1</c>/
/// <c>0</c> or <c>true</c>/<c>false</c>, case-insensitive, surrounding whitespace
/// ignored. Only the accepted values live here; each caller keeps its own fallback
/// policy (a runtime setting throws, an optional switch takes a default, a command
/// opt-in refuses) so the three surfaces cannot disagree about what <c>1</c> means.
/// </summary>
public static class EnvironmentBool {
	public static bool TryParse(string? rawValue, out bool value) {
		value = false;
		if (string.IsNullOrWhiteSpace(rawValue)) {
			return false;
		}

		var trimmed = rawValue.Trim();
		if (trimmed.Equals("1", StringComparison.Ordinal)) {
			value = true;
			return true;
		}

		if (trimmed.Equals("0", StringComparison.Ordinal)) {
			return true;
		}

		if (trimmed.Equals("true", StringComparison.OrdinalIgnoreCase)) {
			value = true;
			return true;
		}

		return trimmed.Equals("false", StringComparison.OrdinalIgnoreCase);
	}
}
