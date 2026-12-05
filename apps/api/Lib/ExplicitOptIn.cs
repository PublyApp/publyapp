namespace PublyApp.Api.Lib;

/// <summary>
/// One contract for the environment flags that opt a test-only or command-only entry point
/// in (#1319 boot-log probe, #2561 OpenAPI generation): <c>"1"</c> or <c>"true"</c>
/// (case-insensitive, surrounding whitespace ignored) accepts, everything else refuses
/// loudly — never a silent fallback. Sharing the parser keeps the two gates from drifting
/// apart on the next edit; a padded value from an env file, a Windows CI secret or shell
/// quoting must mean the same thing to both.
/// </summary>
public static class ExplicitOptIn {
	/// <summary>
	/// Exit code for a refused boot/command: 78 = EX_CONFIG (sysexits.h), "configuration
	/// error", so a misconfigured container command dies with a distinctly non-zero,
	/// non-crash code.
	/// </summary>
	public const int RejectedExitCode = 78;

	/// <summary>
	/// Exact-value contract: unset/blank refuses, <c>"1"</c> or <c>"true"</c>
	/// (case-insensitive) accepts, anything else refuses. Ordinal comparisons — never
	/// <c>ToLower()</c> dispatch (PUBLY0003).
	/// </summary>
	public static bool IsAccepted(string? rawValue) {
		if (string.IsNullOrWhiteSpace(rawValue)) {
			return false;
		}

		var trimmed = rawValue.Trim();
		return trimmed.Equals("1", StringComparison.Ordinal)
			|| trimmed.Equals("true", StringComparison.OrdinalIgnoreCase);
	}
}
