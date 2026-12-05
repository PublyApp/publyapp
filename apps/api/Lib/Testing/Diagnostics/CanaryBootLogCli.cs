using System.Diagnostics;

using PublyApp.Api.Lib.Diagnostics;

namespace PublyApp.Api.Lib.Testing.Diagnostics;

/// <summary>
/// Runs the shipped API assembly as a child process and hands back the exit code plus the
/// raw output streams (#1309/#1319 probe harness). By default the child inherits this
/// process's environment (Testcontainers connection string, master key), so the witness
/// call sites in Program.Main run for real — same child-process pattern as the probes in
/// AppRoleComposition.Spec and SeederGateProbeCli; <c>inheritEnvironment: false</c> keeps
/// only OS plumbing and the explicit entries.
/// <para>
/// Lives under Lib/Testing so it compiles ONLY into the test project (the API csproj
/// excludes Lib/Testing/**); the shipped artifact stays untouched.
/// </para>
/// </summary>
public static class CanaryBootLogCli {
	// OS plumbing only: the child needs its runtime and a temp/home directory, never an
	// app config value. Everything else is dropped for the isolated-environment specs.
	private static readonly string[] _PassThroughEnvironmentKeys = [
		"PATH",
		"HOME",
		"DOTNET_ROOT",
		"DOTNET_HOST_PATH",
		"TMPDIR",
		"TEMP",
		"TMP",
		"LANG",
		"LC_ALL",
	];

	/// <summary>
	/// Launches the API assembly in emit mode. Throws if the child exits non-zero, emits no
	/// markers (probe not wired into Main), or emits markers without a begin line.
	/// <para>
	/// Round-1 fix (#1319): the probe is honoured ONLY in test-shaped hosting
	/// environments, so the default emit shape pins Development (the suite's sanctioned
	/// acceptance environment) alongside the test-only flag. A caller may still pin its
	/// own host environment through <paramref name="env"/>; it is then used verbatim.
	/// </para>
	/// </summary>
	public static IReadOnlyList<string> CaptureBootLogLines(
		string[] assemblyArgs,
		Dictionary<string, string>? env = null
	) {
		// #1319: emit mode IS the probe's acceptance path, so the call must present the
		// test-only flag explicitly — the boot gate hard-rejects the probe arg without
		// it (exit 78). RunBootProcess strips any ambient copy of the flag first; this
		// entry deliberately re-adds it for emit calls only, leaving refusal cases
		// (which go through RunBootProcess directly) fully hermetic.
		var callerEnv = env ?? [];
		var childEnv = new Dictionary<string, string>(callerEnv) {
			[CanaryBootLogProbe.TestOnlyFlagName] = "true",
		};
		var pinsAHostEnvironment = callerEnv.Keys.Any(
			key => key is "ASPNETCORE_ENVIRONMENT" or "DOTNET_ENVIRONMENT"
		);
		if (!pinsAHostEnvironment) {
			childEnv["ASPNETCORE_ENVIRONMENT"] = EnvironmentNames.Development;
		}

		var (exitCode, stdout, _) = CanaryBootLogCli.RunBootProcess(assemblyArgs, childEnv);

		if (exitCode != CanaryBootLogProbe.SuccessExitCode) {
			throw new InvalidOperationException(
				$"Canary boot-log emit process exited {exitCode} (expected "
					+ $"{CanaryBootLogProbe.SuccessExitCode}). Stdout:\n{stdout}");
		}

		if (!stdout.Contains(CanaryBootLogProbe.BeginMarker)) {
			throw new InvalidOperationException(
				"Canary boot-log emit process produced no capture markers — is the probe "
					+ $"arg actually wired into Program.Main? Stdout:\n{stdout}");
		}

		return CanaryBootLogCli._ExtractLines(stdout);
	}

	/// <summary>
	/// Launches the shipped assembly with the given args and returns the exit code plus
	/// both streams verbatim (#1319: the guard specs assert refusals, whose plain-words
	/// cause travels on stderr). <paramref name="env"/> keys pin/override what the boot
	/// needs. <see cref="CanaryBootLogProbe.TestOnlyFlagName"/> is REMOVED from the child
	/// environment first so a guard spec can only enable the probe through an explicit
	/// entry in <paramref name="env"/> — ambient leakage from the test process can never
	/// silently flip a refusal case into an acceptance case.
	/// <para>
	/// <paramref name="inheritEnvironment"/> false spawns the child with only OS plumbing
	/// (PATH/HOME/dotnet location) and the explicit <paramref name="env"/> entries, so a
	/// spec can prove a command needs no runtime configuration even though the test host
	/// process sets every required variable.
	/// </para>
	/// <para>
	/// <paramref name="workingDirectory"/> defaults to the test assembly's directory. Pass a
	/// directory outside the repository to keep a child that boots the app from finding the
	/// repo's gitignored <c>.env.development</c> through the upward walk.
	/// </para>
	/// </summary>
	public static (int ExitCode, string Stdout, string Stderr) RunBootProcess(
		string[] assemblyArgs,
		Dictionary<string, string> env,
		bool inheritEnvironment = true,
		string? workingDirectory = null
	) {
		var assemblyPath = typeof(Program).Assembly.Location;
		var assemblyDirectory = Path.GetDirectoryName(assemblyPath) ?? string.Empty;

		var startInfo = new ProcessStartInfo {
			FileName = Environment.ProcessPath ?? "dotnet",
			UseShellExecute = false,
			RedirectStandardOutput = true,
			RedirectStandardError = true,
			WorkingDirectory = workingDirectory ?? assemblyDirectory,
		};

		startInfo.ArgumentList.Add("exec");
		startInfo.ArgumentList.Add(assemblyPath);
		foreach (var arg in assemblyArgs) {
			startInfo.ArgumentList.Add(arg);
		}

		if (inheritEnvironment) {
			CanaryBootLogCli._PinHostEnvironment(startInfo, env);
		} else {
			CanaryBootLogCli._KeepOnlyPassThroughEnvironment(startInfo);
		}

		// Hermeticity for the #1319 guard specs: strip the test-only flag unless THIS call
		// explicitly provides it, so the refusal cases below cannot be defeated by an
		// ambient PUBLYAPP_TEST_BOOT_PROBE leaking in from the test process.
		startInfo.Environment.Remove(CanaryBootLogProbe.TestOnlyFlagName);
		foreach (var (key, value) in env) {
			startInfo.Environment[key] = value;
		}

		using var process = Process.Start(startInfo);
		if (process is null) {
			throw new InvalidOperationException(
				"Failed to spawn the canary boot-log probe process."
			);
		}
		var stdoutTask = process.StandardOutput.ReadToEndAsync();
		var stderrTask = process.StandardError.ReadToEndAsync();
		if (!process.WaitForExit(milliseconds: 120_000)) {
			process.Kill(entireProcessTree: true);
			throw new InvalidOperationException(
				"Canary boot-log emit process timed out after 120s.");
		}

		return (
			process.ExitCode,
			stdoutTask.GetAwaiter().GetResult(),
			stderrTask.GetAwaiter().GetResult()
		);
	}

	/// <summary>Drops every inherited variable except the OS plumbing the child runtime needs.</summary>
	private static void _KeepOnlyPassThroughEnvironment(ProcessStartInfo startInfo) {
		var inherited = new Dictionary<string, string?>(startInfo.Environment);
		startInfo.Environment.Clear();
		foreach (var key in CanaryBootLogCli._PassThroughEnvironmentKeys) {
			if (inherited.TryGetValue(key, out var value) && value is not null) {
				startInfo.Environment[key] = value;
			}
		}
	}

	/// <summary>
	/// The child inherits the parent's environment (all AppEnvironment config values are present
	/// as real process env vars); these keys pin/override what the boot needs. Round-1 fix
	/// (#1319): a caller may PIN the child's host environment explicitly — the guard specs must be
	/// able to drive Production/Staging/unset to prove the probe's environment clause refuses
	/// there even with the flag. Only when NO host environment key is provided do we still default
	/// the child to Production, so every pre-existing refusal case keeps running against the
	/// deployed-container shape it was written for. A BLANK pinned value means the variable must
	/// be ABSENT in the child (the bare-container shape), never inherited from this test process
	/// and never an empty string.
	/// </summary>
	private static void _PinHostEnvironment(
		ProcessStartInfo startInfo,
		Dictionary<string, string> env
	) {
		var pinsAHostEnvironment = env.Keys.Any(
			key => key is "ASPNETCORE_ENVIRONMENT" or "DOTNET_ENVIRONMENT"
		);
		if (!pinsAHostEnvironment) {
			startInfo.Environment["ASPNETCORE_ENVIRONMENT"] = EnvironmentNames.Production;
			startInfo.Environment.Remove("DOTNET_ENVIRONMENT");
			return;
		}

		foreach (var key in new[] { "ASPNETCORE_ENVIRONMENT", "DOTNET_ENVIRONMENT" }) {
			if (!env.TryGetValue(key, out var pinnedValue)
				|| string.IsNullOrWhiteSpace(pinnedValue)) {
				// Not pinned, or pinned-absent: the child must not inherit this
				// process's copy (_GetHostEnvironmentName would read it otherwise).
				startInfo.Environment.Remove(key);
				continue;
			}

			startInfo.Environment[key] = pinnedValue;
		}
	}

	private static IReadOnlyList<string> _ExtractLines(string stdout) {
		return stdout.Split('\n')
			.Where(line => line.StartsWith(CanaryBootLogProbe.LinePrefix, StringComparison.Ordinal))
			.Select(line => line[CanaryBootLogProbe.LinePrefix.Length..])
			.ToArray();
	}
}
