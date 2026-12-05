using System.Collections.Concurrent;
using System.Globalization;

using Serilog.Configuration;
using Serilog.Core;
using Serilog.Events;

namespace PublyApp.Api.Lib.Diagnostics;

/// <summary>
/// Boot-log probe (#1309): lets the integration suite observe the canary pass line a REAL
/// boot emits, by running the shipped assembly as a child process with
/// <see cref="EmitArg"/>. Activation is arg-gated: every normal boot (local dev, docker,
/// deployed containers, build-time doc-gen) never passes the arg, so the capture sink is
/// not attached and the exit ramps in Program.Main fall through instantly.
/// <para>
/// The witness call sites themselves stay the REAL ones in Program.Main — the probe only
/// attaches a passive in-memory Serilog sink (<see cref="AttachSinkIfRequested"/>, called
/// from LoggerConfigExtensions.BuildLoggerConfiguration) and provides a clean exit ramp
/// AFTER the boot gates (Program calls <see cref="TryExitAfterBootGate"/> in both role
/// branches), so the committed spec asserts the artifact Main actually produces, not a
/// model of it.
/// </para>
/// </summary>
public static class CanaryBootLogProbe {
	public const string EmitArg = "--emit-canary-boot-log";
	public const string LinePrefix = "CANARY_LOG:";
	public const string BeginMarker = "CANARY_BOOT_LOG_BEGIN";
	public const string EndMarker = "CANARY_BOOT_LOG_END";
	public const int SuccessExitCode = CliExitCodes.Success;
	// #1319: the probe arg is rejected unless this exact test-only environment flag is
	// also set (value "1" or "true"); see IsTestOnlyFlagSatisfied in this file.
	public const string TestOnlyFlagName = "PUBLYAPP_TEST_BOOT_PROBE";
	// Round-1 fix (#1319): refusal wording used when NEITHER host-environment variable is
	// present (bare container): there is no resolved environment name to quote, so the
	// message states explicitly that the environment did not resolve to a test one.
	public const string UnresolvedEnvironmentText =
		"the hosting environment is not set";
	// Exit code for a refused boot: 78 = EX_CONFIG (sysexits.h), "configuration error",
	// so a misconfigured container command dies with a distinctly non-zero, non-crash code.
	public const int RejectedExitCode = 78;

	private static bool _Requested;
	private static BootLogCaptureSink? _Sink;

	/// <summary>
	/// Program.Main calls this before any host builder runs, so the capture sink exists
	/// when ConfigureLogger composes the pipeline. Returns true when the probe arg is
	/// present; every normal boot returns false and nothing is captured anywhere.
	/// <para>
	/// #1319: presence of <see cref="EmitArg"/> alone is HARD-REJECTED — the process exits
	/// non-zero (<see cref="RejectedExitCode"/>) with a plain-words cause naming
	/// <see cref="TestOnlyFlagName"/>, before any host or database connection exists.
	/// With the arg, the shipped Main would otherwise return right after the witness
	/// gates with exit code 0 and NO host started (worker: no job engine; web api: no
	/// socket) — a misconfigured container command would produce a clean-looking total
	/// outage. Only an explicit test-only flag value ("1" or "true") lets the probe run;
	/// any other value fails loud.
	/// </para>
	/// <para>
	/// Round-1 fix (#1319 adversarial review): the flag alone is NOT containment — a
	/// deployed container with <c>PUBLYAPP_TEST_BOOT_PROBE=1</c> in its environment would
	/// re-enable the probe and reproduce the exact #1317 no-host exit-0 outage. The probe
	/// argument is therefore refused EVERYWHERE except a test-shaped hosting environment:
	/// it is honoured ONLY when ASPNETCORE_ENVIRONMENT/DOTNET_ENVIRONMENT resolves to
	/// Development or Testing. Production, Staging, or an UNSET environment (what a bare
	/// container gets) refuses with <see cref="RejectedExitCode"/> even WITH the flag —
	/// fail closed. Same stance as unsigned module assemblies: refused everywhere except
	/// non-production.
	/// </para>
	/// </summary>
	public static bool ActivateIfRequested(string[] args) {
		if (!args.Any(arg => arg.Equals(CanaryBootLogProbe.EmitArg, StringComparison.Ordinal))) {
			return false;
		}

		CanaryBootLogProbe._EnforceTestOnlyGate();
		CanaryBootLogProbe._Requested = true;
		CanaryBootLogProbe._Sink = new BootLogCaptureSink();
		return true;
	}

	// Exits the process when the probe arg is present without an explicit test-only
	// opt-in, or outside a test-shaped hosting environment. Never returns on the refusal
	// path.
	private static void _EnforceTestOnlyGate() {
		var rawValue = Environment.GetEnvironmentVariable(CanaryBootLogProbe.TestOnlyFlagName);
		if (CanaryBootLogProbe._IsTestOnlyFlagValueAccepted(rawValue)
			&& AppEnvironment.IsProbeAllowedHostEnvironment()) {
			return;
		}

		var cause = $"{CanaryBootLogProbe.EmitArg} was refused: "
			+ $"{CanaryBootLogProbe._DescribeRefusalCause(rawValue)}.";
		CliFailure.Exit(cause, CanaryBootLogProbe.RejectedExitCode);
	}

	// Transparent-failure rule (owner product policy): the refusal names BOTH the probe
	// argument (prefixed by the caller) and its cause in plain words. Cause order: the
	// hosting-environment half first (round-1 #1319) — quoting the resolved environment
	// name when there is one, stating the unset case explicitly for a bare container —
	// then the flag half when the flag itself is absent/unaccepted, then the
	// sanctioned-shape tail naming <see cref="TestOnlyFlagName"/>.
	private static string _DescribeRefusalCause(string? rawValue) {
		var causes = new List<string>();
		var flagAccepted = CanaryBootLogProbe._IsTestOnlyFlagValueAccepted(rawValue);

		if (!AppEnvironment.IsProbeAllowedHostEnvironment()) {
			causes.Add(AppEnvironment.TryGetHostEnvironmentName(out var resolved)
				? $"refused: environment '{resolved}' is not a test environment; the "
					+ "test-only flag is ignored here"
				: $"{CanaryBootLogProbe.UnresolvedEnvironmentText}: neither ASPNETCORE_ENVIRONMENT nor "
					+ "DOTNET_ENVIRONMENT is set, which counts as a production-shaped "
					+ "process; the test-only flag is ignored here");
		}

		if (!flagAccepted) {
			causes.Add(string.IsNullOrWhiteSpace(rawValue)
				? $"{CanaryBootLogProbe.TestOnlyFlagName} is not set"
				: $"{CanaryBootLogProbe.TestOnlyFlagName} has the unaccepted value '{rawValue}'.");
		}

		return string.Join("; ", causes)
			+ " This boot-log probe argument must never reach a deployed container or a "
			+ "normal boot: it only works when the hosting environment is a test "
			+ $"environment ({EnvironmentNames.Development}/{EnvironmentNames.Testing}) "
			+ $"AND {CanaryBootLogProbe.TestOnlyFlagName} is set to exactly '1' or 'true', which is "
			+ "reserved for the API integration suite.";
	}

	// Exact-value contract: unset/blank refuses, "1"/"true" (case-insensitive) accepts,
	// anything else refuses loudly (never a silent fallback). Ordinal comparisons —
	// never ToLower() dispatch (PUBLY0003).
	private static bool _IsTestOnlyFlagValueAccepted(string? rawValue) {
		if (string.IsNullOrWhiteSpace(rawValue)) {
			return false;
		}

		var trimmed = rawValue.Trim();
		return trimmed.Equals("1", StringComparison.Ordinal)
			|| trimmed.Equals("true", StringComparison.OrdinalIgnoreCase);
	}

	/// <summary>
	/// LoggerConfigExtensions.BuildLoggerConfiguration calls this while composing the
	/// Serilog graph: attaches the capture sink INSIDE the sanitized wrapper when (and
	/// only when) the probe activated. No-op for every normal boot.
	/// </summary>
	public static void AttachSinkIfRequested(LoggerSinkConfiguration sinkConfiguration) {
		if (CanaryBootLogProbe._Sink is not null) {
			sinkConfiguration.Sink(CanaryBootLogProbe._Sink);
		}
	}

	/// <summary>
	/// Program.Main's exit ramp, placed AFTER the master-key witness gate in BOTH role
	/// branches: when the probe activated, dumps the captured rendered messages as
	/// prefixed lines between the begin/end markers and reports the args as handled
	/// (Main returns without starting the host). Returns false immediately otherwise.
	/// </summary>
	public static bool TryExitAfterBootGate() {
		if (!CanaryBootLogProbe._Requested || CanaryBootLogProbe._Sink is null) {
			return false;
		}

		Console.WriteLine(CanaryBootLogProbe.BeginMarker);
		foreach (var message in CanaryBootLogProbe._Sink.Snapshot()) {
			Console.WriteLine(CanaryBootLogProbe.LinePrefix + message);
		}
		Console.WriteLine(CanaryBootLogProbe.EndMarker);
		Environment.ExitCode = CanaryBootLogProbe.SuccessExitCode;
		return true;
	}
}

/// <summary>
/// Passive in-memory Serilog sink used only by the boot-log probe: records every rendered
/// message that reaches the pipeline. Thread-safe; the child process reads one final
/// snapshot at the exit ramp.
/// </summary>
public sealed class BootLogCaptureSink : ILogEventSink {
	private readonly ConcurrentQueue<string> _Messages = new();

	public IReadOnlyList<string> Snapshot() {
		return this._Messages.ToArray();
	}

	public void Emit(LogEvent logEvent) {
		this._Messages.Enqueue(logEvent.RenderMessage(CultureInfo.InvariantCulture));
	}
}
