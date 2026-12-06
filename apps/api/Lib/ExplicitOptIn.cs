namespace PublyApp.Api.Lib;

/// <summary>
/// One contract for the environment flags that opt a test-only or command-only entry point
/// in (#1319 boot-log probe, #2561 OpenAPI generation): only the true spellings of
/// <see cref="EnvironmentBool"/> accepts (<c>"1"</c> or <c>"true"</c>, case-insensitive,
/// surrounding whitespace ignored); everything else — including the explicit false
/// spellings — refuses loudly, never a silent fallback. The value contract lives in one
/// parser, so a padded value from an env file, a Windows CI secret or shell quoting means
/// the same thing here and in the runtime settings.
/// </summary>
public static class ExplicitOptIn {
	/// <summary>
	/// Exit code for a refused boot/command: 78 = EX_CONFIG (sysexits.h), "configuration
	/// error", so a misconfigured container command dies with a distinctly non-zero,
	/// non-crash code.
	/// </summary>
	public const int RejectedExitCode = 78;

	/// <summary>
	/// Opt-in contract: unset/blank refuses, a true value (<c>"1"</c>/<c>"true"</c>,
	/// case-insensitive) accepts, everything else — <c>"0"</c>/<c>"false"</c> included —
	/// refuses.
	/// </summary>
	public static bool IsAccepted(string? rawValue) {
		return EnvironmentBool.TryParse(rawValue, out var accepted) && accepted;
	}
}
