using System.Diagnostics;

using FluentAssertions;

using PublyApp.Api.Lib.Diagnostics;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>
/// Pins #1019: <c>DotNetEnv.LoadOptions.NoClobber()</c> (AppEnvironment.cs,
/// <c>_LoadDotEnvIfDevelopment</c>) must make an explicit process environment variable win
/// over the checked-in <c>.env.development</c> file's value for it, while a variable the
/// process never sets must still fall back to the file — for ANY dotenv-backed variable,
/// not only APP_ROLE.
///
/// Runs the REAL api assembly out-of-process via the <c>--print-hosted-services</c> probe
/// (<see cref="HostedServiceManifestCli"/>) against a synthetic, throwaway
/// <c>.env.development</c> in an isolated temp directory — never the repo's own file. No
/// Docker involved: POSTGRES_CONNECTION_STRING only needs to be well-formed
/// (<c>_BeValidPostgresConnectionString</c> parses it with <c>NpgsqlConnectionStringBuilder</c>
/// and never connects), and the probe never calls <c>IHostedService.StartAsync</c>.
///
/// Cases cover the Development fallback, an explicit process override for APP_ROLE and
/// FRONT_URL, the Production-classified unset-host-environment path, and the
/// Testing/Staging/Production path that must never consult the file.
/// </summary>
public sealed class AppEnvironmentDotEnvPrecedenceSpec : IDisposable {
	// Registered only for the Worker/All roles (JobsServiceRegistration.AddWorkerServices) —
	// its presence/absence in the resolved hosted-service manifest is the observable proof of
	// which APP_ROLE actually won.
	private const string _WorkerOnlyHostedServiceTypeName =
		"PublyApp.Api.Infrastructure.Jobs.WorkerMigrationStartupGate";

	private readonly string _TempDirectory;
	private readonly string _EnvFilePath;

	// The synthetic connection string points at 192.0.2.1 — TEST-NET-1 (RFC 5737), reserved
	// specifically for documentation/examples and never assigned to a real host. The
	// probe-based cases below never dial it (_BeValidPostgresConnectionString only parses
	// it), so the reserved address is defence in depth: no real database can ever
	// legitimately answer there, on any machine, independent of what happens to be running
	// locally. `Timeout=1` bounds any connection attempt regardless of how the network
	// stack responds to the reserved address (immediate reject, or silent drop until
	// Npgsql's own timeout fires).
	private const string _UnreachablePostgresConnectionString =
		"Host=192.0.2.1;Port=1;Database=publyapp_precedence_test;" +
		"Username=postgres;Password=not-a-real-password;Timeout=1";

	// Every AppEnvironment-required variable with a validator-passing placeholder (mirrors
	// .env.example). Individual tests override only the key(s) they care about — never share
	// a single fixed file across tests, so each case's file contents are exactly what that
	// case's comment claims.
	private static readonly Dictionary<string, string> _BaseRequiredValues = new() {
		["APP_NAME"] = "PublyApp",
		["FRONT_URL"] = "http://localhost:5050",
		// Round-3 review: this MUST NOT be port 5454 — this repository's actual shared local
		// development PostgreSQL endpoint (Aspire AppHost). The probe-based cases below never
		// dial it (_BeValidPostgresConnectionString only parses it); the reserved address is
		// defence in depth — see _UnreachablePostgresConnectionString's own comment.
		["POSTGRES_CONNECTION_STRING"] = AppEnvironmentDotEnvPrecedenceSpec._UnreachablePostgresConnectionString,
		["RESEND_API_KEY"] = "not-a-real-key",
		["DEFAULT_EMAIL_SENDER_NAME"] = "PublyApp Support",
		["DEFAULT_EMAIL_SENDER_EMAIL"] = "no-reply@example.com",
		["STAFF_OWNER_EMAIL"] = "owner@example.com",
		["STAFF_OWNER_BOOTSTRAP_CODE"] = "not-a-real-code",
		["SESSION_TOKEN_HEADER_KEY"] = "X-Session-Token",
		["TENANT_ID_HEADER_KEY"] = "X-PublyApp-TenantId",
		["SESSION_EXPIRY_DAYS"] = "7",
		["PASSWORD_MIN_LENGTH"] = "12",
		["EMAIL_VERIFY_TOKEN_LENGTH"] = "25",
		["EMAIL_VERIFY_TOKEN_VALIDITY_DURATION"] = "7",
		["PASSWORD_RESET_TOKEN_LENGTH"] = "25",
		["PASSWORD_RESET_TOKEN_VALIDITY_DURATION"] = "7",
		["INVITATION_TOKEN_LENGTH"] = "32",
		["APP_ROLE"] = "all",
	};

	public AppEnvironmentDotEnvPrecedenceSpec() {
		this._TempDirectory = Directory.CreateTempSubdirectory("publyapp-dotenv-precedence-").FullName;
		this._EnvFilePath = Path.Combine(this._TempDirectory, ".env.development");
	}

	public void Dispose() {
		Directory.Delete(this._TempDirectory, recursive: true);
	}

	// Writes the synthetic .env.development for one test case: _BaseRequiredValues with the
	// given overrides applied. Called explicitly per test (never in the constructor) so each
	// test's file contents are visible at its own call site, not shared/implicit.
	private void _WriteEnvFile(IReadOnlyDictionary<string, string>? overrides = null) {
		var values = new Dictionary<string, string>(AppEnvironmentDotEnvPrecedenceSpec._BaseRequiredValues);
		if (overrides is not null) {
			foreach (var (key, value) in overrides) {
				values[key] = value;
			}
		}

		var lines = values.Select(pair => $"{pair.Key}=\"{pair.Value}\"");
		File.WriteAllText(this._EnvFilePath, string.Join('\n', lines));
	}

	[Fact]
	public async Task ItShouldResolveApiRoleWhenTheProcessExplicitlySetsAppRoleOverTheFilesAll() {
		this._WriteEnvFile(); // APP_ROLE="all" (the base/default value).

		var resolved = AppEnvironmentDotEnvPrecedenceSpec._ParseHostedServices(await this._RunProbeAsync(
			hostEnvironment: "Development",
			processOverrides: new Dictionary<string, string?> { ["APP_ROLE"] = "api" }));

		resolved.Should().NotBeEmpty(
			"the api role starts at least the web host service, so a clean probe is non-empty");
		resolved.Should().NotContain(
			AppEnvironmentDotEnvPrecedenceSpec._WorkerOnlyHostedServiceTypeName,
			"an explicit process APP_ROLE=api must win over .env.development's APP_ROLE=\"all\" " +
				"(#1019) — if the file clobbered it, the worker gate would be registered");
	}

	// Round-2 review: the ORIGINAL version of this test used file APP_ROLE="all" — which is
	// ALSO Development's own default for an absent APP_ROLE (AppEnvironment.cs,
	// IsAppRoleDefaultAllowed). That meant a mutation which silently applied the language
	// default instead of ever reading the file produced the identical observed graph, and the
	// test could not tell the difference. Verified directly: mutating
	// _LoadDotEnvIfDevelopment() to delete APP_ROLE whenever the process had not set it (so the
	// file is genuinely never consulted for that key) still passed the original assertion.
	//
	// Fixed by using file APP_ROLE="api" — a value Development's default NEVER produces on its
	// own (the default is unconditionally "all"). If the file is genuinely consulted, the
	// worker gate is ABSENT (api role). If a bug instead silently fell back to the language
	// default, the worker gate would be PRESENT (all role) — the two outcomes are now
	// observably different, so this assertion has a real mutation that fails it.
	[Fact]
	public async Task ItShouldFallBackToTheFilesAppRoleWhenTheProcessNeverSetsIt() {
		this._WriteEnvFile(new Dictionary<string, string> { ["APP_ROLE"] = "api" });

		var resolved = AppEnvironmentDotEnvPrecedenceSpec._ParseHostedServices(await this._RunProbeAsync(
			hostEnvironment: "Development",
			processOverrides: new Dictionary<string, string?> { ["APP_ROLE"] = null }));

		resolved.Should().NotBeEmpty(
			"the api role starts at least the web host service, so a clean probe is non-empty");
		resolved.Should().NotContain(
			AppEnvironmentDotEnvPrecedenceSpec._WorkerOnlyHostedServiceTypeName,
			"omitting the process value entirely must fall back to the FILE's APP_ROLE=\"api\" " +
				"(#1019's other direction) — deliberately NOT \"all\", which is also " +
				"Development's own default for a missing APP_ROLE and would pass even if the " +
				"file were never consulted at all. The worker gate being present here would " +
				"mean the process silently defaulted instead of reading the file.");
	}

	// Round-2 review: every original case observed only APP_ROLE. A mutation that restored
	// process APP_ROLE around the old clobbering Env.Load(path) — leaving every OTHER dotenv
	// key vulnerable to the file — passed all five cases, because none of them checked
	// anything else. #1019's fix is repository-wide (any dotenv key, not a special case for
	// APP_ROLE), so at least one independently observable non-role variable must be checked
	// too.
	//
	// FRONT_URL's validity is the discriminator: the file's value fails
	// AppEnvironmentValidator._BeValidUrl outright, while the process's value is well-formed. If
	// NoClobber protects FRONT_URL like every other key, the process's valid value wins and
	// Initialize() (and therefore the whole probe) succeeds. If a mutation clobbers FRONT_URL
	// specifically (while leaving APP_ROLE alone, as the round-2 mutation did), the file's
	// invalid value wins, AppEnvironment.Initialize() throws before Program.Main ever reaches
	// the CLI probe dispatch, and the process exits non-zero with no EndMarker.
	[Fact]
	public async Task ItShouldResolveTheProcessFrontUrlOverTheFilesInvalidOne() {
		this._WriteEnvFile(new Dictionary<string, string> { ["FRONT_URL"] = "not-a-valid-url" });

		var result = await this._RunProbeAsync(
			hostEnvironment: "Development",
			processOverrides: new Dictionary<string, string?> {
				["APP_ROLE"] = "api",
				["FRONT_URL"] = "http://localhost:59999",
			});

		result.ExitCode.Should().Be(
			HostedServiceManifestCli.SuccessExitCode,
			"the process's well-formed FRONT_URL must win over the file's invalid one for " +
				"Initialize() to succeed at all; a clobbered FRONT_URL fails validation before " +
				$"the probe ever runs. stdout: {result.Stdout} stderr: {result.Stderr}");
		result.Stdout.Should().Contain(HostedServiceManifestCli.EndMarker);
	}

	// An unset host environment resolves to Production, where APP_ROLE is required and must
	// win over the file's APP_ROLE="all". This case reproduces that classification with both
	// host-environment variables genuinely unset (not forced to any value).
	//
	// Unlike the Development fallback case above, there is no silent-default risk to guard
	// against here: with the host environment unset, AppEnvironment.IsAppRoleDefaultAllowed is
	// false (Development/Testing only), so an APP_ROLE genuinely missing from both process and
	// file fails fast requiring it explicitly — it does not quietly default to "all". A
	// resolved Api role here therefore specifically proves the process's export survived the
	// load, not a defaulting coincidence.
	//
	// This case uses the shipped --print-hosted-services probe: a cheap, fast-running check of
	// the environment classification (no child-process host bootstrap, no hosted-service startup).
	[Fact]
	public async Task ItShouldResolveApiRoleUnderAnUnsetHostEnvironment() {
		this._WriteEnvFile();

		var resolved = AppEnvironmentDotEnvPrecedenceSpec._ParseHostedServices(await this._RunProbeAsync(
			hostEnvironment: null,
			processOverrides: new Dictionary<string, string?> {
				["APP_ROLE"] = "api",
				// Required explicitly: the unset classification resolves to Production, and
				// the validator requires TRUSTED_PROXY_CIDRS explicitly set for a production
				// api role (AppEnvironment.cs's AppEnvironmentValidator).
				["TRUSTED_PROXY_CIDRS"] = "127.0.0.1/32,::1/128",
			}));

		resolved.Should().NotBeEmpty(
			"the api role starts at least the web host service, so a clean probe is non-empty");
		resolved.Should().NotContain(
			AppEnvironmentDotEnvPrecedenceSpec._WorkerOnlyHostedServiceTypeName,
			"the process's APP_ROLE=api export — exactly what `just dev` and the EF tooling " +
				"recipes rely on — must win over the file's APP_ROLE=\"all\" under the " +
				"Production-classified unset host environment; the worker gate being present " +
				"would mean the file clobbered it");
	}

	// Testing/Staging/Production must never reach _LoadDotEnvIfDevelopment's DotNetEnv.Env.Load
	// call at all — confirmed here by observation, not by reading the early-return. The
	// synthetic .env.development supplies every required variable (including
	// POSTGRES_CONNECTION_STRING); the process supplies NONE of them. If the file were
	// consulted, Initialize() would succeed. If it is genuinely skipped, the very first
	// _GetRequiredString call (POSTGRES_CONNECTION_STRING) throws before Program.Main ever
	// reaches the --print-hosted-services dispatch, so the process exits non-zero and the
	// exception naming that variable appears on stderr.
	[Theory]
	[InlineData("Testing")]
	[InlineData("Staging")]
	[InlineData("Production")]
	public async Task ItShouldNeverConsultTheFileForNonDevelopmentHostEnvironments(
		string hostEnvironment
	) {
		this._WriteEnvFile();

		var processOverrides = AppEnvironmentDotEnvPrecedenceSpec._RequiredVariableNames
			.ToDictionary(name => name, string? (name) => null);
		var result = await this._RunProbeAsync(hostEnvironment, processOverrides);

		result.ExitCode.Should().NotBe(
			HostedServiceManifestCli.SuccessExitCode,
			$"{hostEnvironment} must never load .env.development, so the required " +
				"POSTGRES_CONNECTION_STRING the synthetic file supplies must be reported missing " +
				$"instead of resolving; stdout: {result.Stdout} stderr: {result.Stderr}");
		result.Stderr.Should().Contain(
			"POSTGRES_CONNECTION_STRING",
			"the failure must specifically be the first required variable the synthetic file " +
				"would have supplied — proving the file was never read, not merely that SOME " +
				"unrelated startup error occurred");
		result.Stdout.Should().NotContain(
			HostedServiceManifestCli.EndMarker,
			"Initialize() must throw before Program.Main ever reaches the CLI probe dispatch");
	}

	private static readonly string[] _RequiredVariableNames = [
		"POSTGRES_CONNECTION_STRING",
		"FRONT_URL",
		"RESEND_API_KEY",
		"STAFF_OWNER_EMAIL",
		"STAFF_OWNER_BOOTSTRAP_CODE",
		"APP_NAME",
		"DEFAULT_EMAIL_SENDER_EMAIL",
		"DEFAULT_EMAIL_SENDER_NAME",
		"SESSION_TOKEN_HEADER_KEY",
		"TENANT_ID_HEADER_KEY",
		"APP_ROLE",
	];

	private sealed record ProbeResult(int ExitCode, string Stdout, string Stderr);

	// Spawns the shipped api assembly as an isolated child process with its working directory
	// pinned to the synthetic temp directory, so FindFileUpwards's parent-walk can only ever
	// discover OUR throwaway file — never the repo's real one. `hostEnvironment` of null
	// leaves BOTH ASPNETCORE_ENVIRONMENT and DOTNET_ENVIRONMENT genuinely unset (the
	// Production classification); any other value forces
	// ASPNETCORE_ENVIRONMENT to it. `processOverrides` sets (or, for a null value, removes) an
	// env var in the CHILD's process environment before it inherits the rest from this test
	// process — used both to inject an explicit value and to strip one this test process
	// might itself carry (e.g. a Testcontainers-supplied POSTGRES_CONNECTION_STRING), which
	// would otherwise mask the very condition under test.
	private Task<ProbeResult> _RunProbeAsync(
		string? hostEnvironment,
		IReadOnlyDictionary<string, string?> processOverrides
	) {
		var assemblyPath = typeof(Program).Assembly.Location;

		var startInfo = new ProcessStartInfo {
			FileName = Environment.ProcessPath ?? "dotnet",
			RedirectStandardOutput = true,
			RedirectStandardError = true,
			UseShellExecute = false,
			WorkingDirectory = this._TempDirectory,
		};
		startInfo.ArgumentList.Add("exec");
		startInfo.ArgumentList.Add(assemblyPath);
		startInfo.ArgumentList.Add(HostedServiceManifestCli.PrintArg);

		if (hostEnvironment is null) {
			startInfo.Environment.Remove("ASPNETCORE_ENVIRONMENT");
		} else {
			startInfo.Environment["ASPNETCORE_ENVIRONMENT"] = hostEnvironment;
		}

		startInfo.Environment.Remove("DOTNET_ENVIRONMENT");

		foreach (var (key, value) in processOverrides) {
			if (value is null) {
				startInfo.Environment.Remove(key);
			} else {
				startInfo.Environment[key] = value;
			}
		}

		return AppEnvironmentDotEnvPrecedenceSpec._RunProcessWithTimeoutAsync(startInfo, TimeSpan.FromSeconds(30));
	}

	// Round-2 fix: the ORIGINAL version of this method called the SYNCHRONOUS
	// process.StandardOutput.ReadToEnd() / StandardError.ReadToEnd() before ever calling
	// WaitForExit(30_000). A child that hangs while keeping either redirected stream open blocks
	// forever in ReadToEnd(), so the 30-second bound was never reached — verified directly: a
	// probe mutated to flush a valid manifest and then sleep indefinitely ran past an external
	// 8-second `timeout` (exit 124) while this method's own assertion never fired (see the commit
	// message for the transcript).
	//
	// Fixed by racing WaitForExitAsync() against Task.Delay(timeout) directly, with the stdout/
	// stderr reads running concurrently as their own tasks rather than gating the timeout behind
	// them. On timeout, the whole process tree is killed (not just the tracked process) — a
	// grandchild `dotnet` process can otherwise survive a single-PID kill and keep holding the
	// redirected pipes open, which is exactly the mechanism that orphaned a live process earlier
	// in this remediation (see the commit message) — so every caller of this helper must let it
	// own the kill, never send a bare SIGTERM/Kill() to `process` itself.
	private static async Task<ProbeResult> _RunProcessWithTimeoutAsync(
		ProcessStartInfo startInfo,
		TimeSpan timeout
	) {
		using var process = Process.Start(startInfo);
		if (process is null) {
			throw new InvalidOperationException(
				"Failed to launch the child process for the probe.");
		}

		var stdoutTask = process.StandardOutput.ReadToEndAsync();
		var stderrTask = process.StandardError.ReadToEndAsync();
		var exitTask = process.WaitForExitAsync();

		using var timeoutCts = new CancellationTokenSource();
		var finished = await Task.WhenAny(exitTask, Task.Delay(timeout, timeoutCts.Token));
		timeoutCts.Cancel();
		if (finished != exitTask) {
			AppEnvironmentDotEnvPrecedenceSpec._TryKillEntireProcessTree(process);

			var partialStdout = await AppEnvironmentDotEnvPrecedenceSpec._ReadWithGraceAsync(stdoutTask);
			var partialStderr = await AppEnvironmentDotEnvPrecedenceSpec._ReadWithGraceAsync(stderrTask);
			throw new TimeoutException(
				$"Child process did not exit within {timeout.TotalSeconds}s; killed the whole " +
					$"process tree. Partial stdout: {partialStdout} Partial stderr: {partialStderr}");
		}

		var stdout = await stdoutTask;
		var stderr = await stderrTask;
		return new ProbeResult(process.ExitCode, stdout, stderr);
	}

	private static void _TryKillEntireProcessTree(Process process) {
		try {
			process.Kill(entireProcessTree: true);
		} catch (InvalidOperationException) {
			// The process exited between the timeout firing and this call — nothing to clean up.
		}
	}

	// Bounds the wait for a stream read after the process tree has already been killed. A
	// grandchild that survived the kill (or a stream whose handle is still draining) should never
	// re-hang the test itself — report what's available and move on.
	private static async Task<string> _ReadWithGraceAsync(Task<string> readTask) {
		using var timeoutCts = new CancellationTokenSource();
		var finished =
			await Task.WhenAny(readTask, Task.Delay(TimeSpan.FromSeconds(5), timeoutCts.Token));
		timeoutCts.Cancel();
		if (finished != readTask) {
			return "(unavailable — a surviving grandchild process may still hold the stream open)";
		}

		return await readTask;
	}

	private static List<string> _ParseHostedServices(ProbeResult result) {
		result.ExitCode.Should().Be(
			HostedServiceManifestCli.SuccessExitCode,
			"the probe composes and exits cleanly; stdout: " + result.Stdout +
				" stderr: " + result.Stderr);
		result.Stdout.Should().Contain(HostedServiceManifestCli.EndMarker);

		return result.Stdout
			.Split('\n')
			.Select(line => line.Trim())
			.Where(line => line.StartsWith(HostedServiceManifestCli.LinePrefix, StringComparison.Ordinal))
			.Select(line => line[HostedServiceManifestCli.LinePrefix.Length..])
			.ToList();
	}
}
