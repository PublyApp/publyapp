using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// Guard for the Aspire AppHost's central claims (issue #1722 / PR #1840).
///
/// The AppHost (apps/apphost/Program.cs) is an executable project that this
/// test project cannot reference — an AppHost referencing the API is one direction
/// only — so the guard drives the AppHost as a process and asserts on what it
/// REPORTS: the constructed resource model (--dump-model) and the boot behavior
/// (--preflight-only, the real boot path). Round-3 review found the previous
/// source-token guards stayed green under a counter-mutation (COUNTER2) that
/// commented out .WithDataVolume(), .WithHostPort(5454) and launchProfileName: null;
/// these tests witness the ARTIFACT instead: the dump is printed by the AppHost
/// itself from the model it actually built, so a behavior removed from the source
/// is a behavior absent from the dump.
///
/// Mutation matrix (each red only its named test):
///   remove .WithDataVolume()        -> ItShouldPersistPostgresDataInANamedVolume
///   remove .WithHostPort(5454)      -> ItShouldPinThePostgresHostPortTo5454
///   drop launchProfileName: null    -> ItShouldKeepTheWorkerOffTheApiPort
///   drop the front endpoint pin     -> ItShouldPinTheFrontHostPortTo5050
///   drop the port-5454 pre-flight   -> ItShouldFailLoudlyWhenHostPort5454IsAlreadyOccupied
///                                     (without the guard, DCP logs 'address already
///                                     in use' only in its internal per-resource logs,
///                                     the AppHost keeps running on an ephemeral port,
///                                     and the console never names the cause — the
///                                     behavioral run then times out and fails)
///   probe becomes a plain bind      -> ItShouldNotMistakeTheKill9ClosingResidueOn5454ForAnOccupiedPort
///   (loses reuse)                      (the post-crash FIN-WAIT-2 residue on 127.0.0.1:5454
///                                     then reads as "occupied" — the false positive on a
///                                     healthy restart — and the test's shipped half reds)
///   Free branch of ProbeBindFault    -> ItShouldFailLoudlyWhenProbeBindFaultKindIsFree
///   loses its loud-fail throw           (the --probe-bind-fault-kind Free drill must exit
///                                     on its own, non-zero, with ProbeBindFreeFallback's
///                                     OWN message — "classified the port as FREE" — naming
///                                     the Free verdict. The post-switch defensive throw
///                                     would also exit non-zero, so the test asserts the
///                                     fallback's message, not just any exit code. A silent
///                                     drill fall-through into a real boot would redden the
///                                     exited-on-its-own assertion instead.)
///
/// Honest caveat on that last entry — measured, issue #1954: removing ONLY the
/// explicit SetSocketOption(ReuseAddress) line DOES redden this test today. The
/// readback runs BEFORE Bind(), so it sees the kernel default (0), not .NET's
/// bind-time reuse default; the probe throws before binding, and the shipped
/// half's fixed exit-code-0 assertion fails (measured: exit 134 with the readback
/// exception on the console). The explicit set is the guarantee the readback
/// checks; keeping it also pins intent against a future change in the managed
/// default. A runtime that pre-enabled reuse at socket creation would make the
/// removal unobservable — that residual is inherently invisible to a behavioral
/// guard and is why the explicit set stays. The test's --plain-bind-preflight
/// half asserts the plain-bind hazard (exit 1 on the residue) as its RED half.
/// Declared rather than overclaimed.
/// </summary>
public sealed partial class AppHostOrchestrationGuardSpec : IDisposable {
	private const int _HostPort = 5454;

	// Same pin as the justfile `just dev` recipe: the implicit build must not
	// run OpenAPI document generation, which boots the app with the ambient
	// .env.development (APP_ROLE=all) while no Postgres is up yet. These tests
	// exercise the AppHost model and port pre-flight, not doc-gen.
	private const string _OpenApiSkipBuildProperty = "--property:OpenApiGenerateDocuments=false";

	// This build runs INSIDE the long-lived VSTest host, next to the API project's
	// GenerateTranslationKeys Exec (which itself starts a nested `dotnet run`) and
	// after the CI job's own `just build-api-full`. Keep it away from every
	// long-lived MSBuild/compiler process shared with those builds: one in-proc
	// node (nothing to attach to), node reuse off (the SDK's own `dotnet test`
	// build invocation does the same), and no shared VBCSCompiler handshake.
	// Issue #2325: on the 2-core CI runners the nested build intermittently never
	// returned and consumed the guard's whole 15-minute budget; a shared, wedged
	// MSBuild/compiler server is indistinguishable from a slow build unless the
	// nested build owns its processes.
	//
	// One shared Debug build so every child run and the residue window
	// (tcp_fin_timeout, ~60s) is not consumed by compiling the AppHost.
	private static readonly Lazy<Task> _AppHostBuild = new(async () => {
		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(15),
			[
				"build", "apps/apphost", "-c", "Debug", "--nologo",
				AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"-maxcpucount:1",
				"-nodeReuse:false",
			]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			$"the warm AppHost build must finish on its own; console tail: …{AppHostOrchestrationGuardSpec._ConsoleTail(run.Console)}"
		);
		run.ExitCode.Should().Be(
			0,
			$"the warm AppHost build must succeed; console tail: …{AppHostOrchestrationGuardSpec._ConsoleTail(run.Console)}"
		);
	});

	// The constructed-model dump, produced once per test process by the real
	// AppHost (--dump-model) and shared by the three artifact assertions.
	private static readonly Lazy<Task<string>> _ModelDump = new(async () => {
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty, "--dump-model"]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			$"the --dump-model mode must exit on its own; console tail: …{AppHostOrchestrationGuardSpec._ConsoleTail(run.Console)}"
		);
		run.ExitCode.Should().Be(
			0,
			$"the --dump-model mode must exit cleanly; console tail: …{AppHostOrchestrationGuardSpec._ConsoleTail(run.Console)}"
		);
		return run.Console;
	});

	private TcpListener? _Occupier;

	public void Dispose() {
		this._Occupier?.Dispose();
		this._Occupier = null;
	}

	[Fact]
	public async Task ItShouldPersistPostgresDataInANamedVolume() {
		var dump = await AppHostOrchestrationGuardSpec._ModelDump.Value;

		AppHostOrchestrationGuardSpec._NamedPostgresVolumeMount().IsMatch(dump).Should().BeTrue(
				"the AppHost must declare a NAMED volume mount on the postgres resource — "
					+ "the dump is printed by the AppHost from the model it actually built. "
					+ "Round-3 counter-mutation: commenting out .WithDataVolume() removed the "
					+ "mount from the model entirely, and every AppHost restart wiped the local "
					+ "database while the source-token guard stayed green. The source must be "
					+ "non-empty (a named volume), otherwise the token would still be satisfied "
					+ "by an anonymous mount. "
					+ $"Dump: {dump}"
			);
	}

	[Fact]
	public async Task ItShouldPinThePostgresHostPortTo5454() {
		var dump = await AppHostOrchestrationGuardSpec._ModelDump.Value;

		dump.Should().Contain(
			"endpoint postgres name=tcp protocol=Tcp hostPort=5454",
			"the AppHost must pin the postgres host port to 5454 in the CONSTRUCTED model — "
				+ "the dump is printed by the AppHost from the model it actually built. "
				+ "Round-3 counter-mutation: commenting out .WithHostPort(5454) put the "
				+ "postgres container back on a random ephemeral port, so the documented "
				+ "Host=localhost;Port=5454 connection string would hit whatever else "
				+ "listens there, while the source-token guard stayed green. The port is "
				+ "part of the local development contract. "
				+ $"Dump: {dump}"
		);
	}

	[Fact]
	public async Task ItShouldKeepTheWorkerOffTheApiPort() {
		var dump = await AppHostOrchestrationGuardSpec._ModelDump.Value;

		dump.Should().Contain(
			"launchProfile worker excluded",
			"the worker's constructed model must carry ExcludeLaunchRoleAnnotation — the "
				+ "dump is printed by the AppHost from the model it actually built. "
				+ "Round-3 counter-mutation: dropping launchProfileName: null made "
				+ "Aspire's AddProject select the 'http' launch role for the worker, "
				+ "which then tried to bind the API's port 5000 (DCP proxy fails with "
				+ "'address already in use'), while the source-token guard stayed green. "
				+ "The worker must have NO launch role: it has no HTTP endpoints. "
				+ $"Dump: {dump}"
		);
	}

	[Fact]
	public async Task ItShouldPinTheFrontHostPortTo5050() {
		var dump = await AppHostOrchestrationGuardSpec._ModelDump.Value;

		dump.Should().Contain(
			"endpoint front name=http protocol=Tcp hostPort=5050 targetPort=5050",
			"the AppHost must pin the front's http endpoint to 5050 in the CONSTRUCTED "
				+ "model — AddViteApp otherwise lets Aspire allocate a random target port and "
				+ "passes it to Vite as `--port`, which overrides server.port: 5050 in "
				+ "vite.config.ts. `just dev` then announces http://localhost:5050 while Vite "
				+ "listens elsewhere (#2305). The dump is printed by the AppHost from the "
				+ "model it actually built. "
				+ $"Dump: {dump}"
		);
	}

	// Issue #1926 point 1: the probe must distinguish AddressAlreadyInUse from
	// other SocketErrors. The AppHost has a guard-only mode --probe-bind-fault
	// that runs the production probe classification path with a synthetic
	// SocketException instead of an OS bind, so the assertion observes the real
	// mapping. AddressAlreadyInUse stays "occupied" (occupied free-side); any
	// other SocketError must be NAMED in plain words (not misreported as
	// "port occupied") so the user follows the real cause. Companion to the
	// existing
	// ItShouldFailLoudlyWhenHostPort5454IsAlreadyOccupied: that test pins the
	// AddressAlreadyInUse half; this one pins the non-AddressAlreadyInUse half
	// (round-4 reviewer finding — a permission-denied bind must NOT redirect
	// the user toward a phantom container).
	[Fact]
	public async Task ItShouldNameNonAddressAlreadyInUseErrorsInsteadOfMisreportingThemAsOccupied() {
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"--", "--probe-bind-fault", "AccessDenied"]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			"the probe-bind-fault mode must finish on its own, fast — not run until "
				+ "the budget kills it"
		);
		run.ExitCode.Should().Be(
			1,
			$"the AppHost must exit non-zero when the probe cannot determine port "
				+ $"state — the silent 'looks free' or 'looks occupied' verdicts both "
				+ $"fail this fix. Actual exit: {run.ExitCode}"
		);
		// The misleading "address already in use" / "stop the container listening
		// on 5454" diagnosis is exactly what the round-4 review caught:
		// it sends the user chasing a phantom listener. The new path MUST NOT
		// repeat it for a non-AddressAlreadyInUse error.
		AppHostOrchestrationGuardSpec._PortGuardMessage().IsMatch(run.Console).Should().BeFalse(
			"a non-AddressAlreadyInUse SocketError must NOT be misreported as "
				+ "'port already in use' — that is the round-4 review finding this "
				+ $"fix removes. Console: {run.Console}"
		);
		run.Console.Should().Contain(
			"AccessDenied",
			"the real SocketError name must appear in the diagnostic so the user "
				+ $"follows the actual cause (permission denied here). Console: {run.Console}"
		);
	}

	// Issue #1926 point 1 — companion to the above: the synthetic AddressAlreadyInUse
	// fault must route through the same loud "occupied" path the real bind does.
	// Guards against a regression where --probe-bind-fault diverges from the
	// production probe (the fault mode would silently misclassify while the real
	// probe still said "occupied", and this guard would never notice).
	[Fact]
	public async Task ItShouldKeepReportingAddressAlreadyInUseThroughTheProbeBindFaultHook() {
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"--", "--probe-bind-fault", "AddressAlreadyInUse"]
		);

		run.ExitedOnItsOwn.Should().BeTrue();
		run.ExitCode.Should().Be(1, $"actual: {run.ExitCode}");
		AppHostOrchestrationGuardSpec._PortGuardMessage().IsMatch(run.Console).Should().BeTrue(
			"synthetic AddressAlreadyInUse must trigger the SAME loud 'occupied' "
				+ "diagnosis the real bind does, so the guard pins the production "
				+ $"probe too. Console: {run.Console}"
		);
	}

	// Issue #1953: the Free branch of ProbeBindFault (and the --probe-bind-fault-kind
	// Free drill) must be a LOUD failure AT THE PROBE ITSELF — ProbeBindFreeFallback
	// throws InvalidOperationException naming the Free verdict. The Free branch is
	// unreachable from the production classifier today (ClassifyBindException never maps
	// a synthetic SocketException to Free), but if a future change makes it reachable, a
	// quiet return would fall through toward a real AppHost boot from a guard-only test
	// hook (probe turns into a real start). This test forces the Free verdict via
	// --probe-bind-fault-kind Free and asserts the process exits ON ITS OWN, non-zero,
	// with ProbeBindFreeFallback's OWN message in the console.
	//
	// Why the message, and not just the exit code: the --probe-bind-fault-kind block ends
	// with a defensive throw (falling through would boot the AppHost), so flattening
	// ProbeBindFreeFallback alone — the mutation chosen against this test — still exits
	// non-zero through that defensive throw, with its fall-through text. The message
	// assertion pins the fallback itself: the drill must end on the fallback's loud
	// failure naming the Free verdict, not on a masked fall-through. The mutation is
	// replacing the throw in ProbeBindFreeFallback with `return;`: it reddens here with
	// the defensive throw's text, showing exactly why the message assertion is stronger
	// than the exit code.
	//
	// Honest disclosure: restoring the ORIGINAL pre-#1953 silent-boot defect (a plain
	// fall-through) requires BOTH flattening the fallback AND removing the two defensive
	// throws (after --probe-bind-fault and after --probe-bind-fault-kind). Doing so makes
	// the drill boot Aspire, and the exited-on-its-own assertion below then reddens (the
	// budget kills the process). No single mutation can restore the boot while keeping
	// this test green.
	[Fact]
	public async Task ItShouldFailLoudlyWhenProbeBindFaultKindIsFree() {
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"--", "--probe-bind-fault-kind", "Free"]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			"the --probe-bind-fault-kind Free mode must finish on its own, fast — "
				+ "not run until the budget kills it (a silent fall-through would boot Aspire "
				+ "and the budget would kill it, masking the regression)"
		);
		run.ExitCode.Should().NotBe(
			0,
			"the Free branch must exit non-zero — ProbeBindFreeFallback throws, so "
				+ "a zero exit means the process fell through and never failed. "
				+ $"Actual exit: {run.ExitCode}. Console: {run.Console}"
		);
		run.Console.Should().Contain(
			"classified the port as FREE",
			"the loud failure must come from ProbeBindFreeFallback's OWN message, naming "
				+ "the Free verdict in plain words. The post-switch defensive throw also "
				+ "exits non-zero, so this is the assertion that distinguishes the fallback "
				+ "from a masked fall-through: flattening ProbeBindFreeFallback (mutation) "
				+ "reddens here with the defensive throw's text, not the fallback's. "
				+ $"Console: {run.Console}"
		);
	}

	// Issue #1926 point 2 — round-2 reviewer finding: two probe-bind-fault /
	// preflight messages produced "whether127.0.0.1:5454" — the word and the
	// address glued together, so a user scanning the diagnostic at the moment
	// of the crash read it as one token. The fix is one space; the assertion
	// below pins the invariant by detecting ANY missing space, not by pinning
	// the wording (a rephrase of the surrounding sentence stays GREEN; an
	// alphanumeric glued to the address stays RED).
	[Fact]
	public async Task ItShouldPrintHostPort5454DetachedFromPrecedingText() {
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"--", "--probe-bind-fault", "AccessDenied"]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			"the probe-bind-fault mode must finish on its own — not run until "
				+ "the budget kills it"
		);
		run.Console.Should().Contain(
			"127.0.0.1:5454",
			"the Other-branch diagnostic must name the address so the user "
				+ $"can locate the offending listener. Console: {run.Console}"
		);
		AppHostOrchestrationGuardSpec._HostPort5454DetachedFromPrecedingText().IsMatch(run.Console).Should().BeFalse(
			"the address must be separated from the preceding word by whitespace "
				+ "or punctuation; an alphanumeric glued to it ('...whether127.0.0.1:5454', "
				+ "'...if127.0.0.1:5454', ...) reads as one token at the moment "
				+ "the user most needs the diagnostic — the round-2 reviewer "
				+ $"finding. Console: {run.Console}"
		);
	}

	[Fact]
	public async Task ItShouldFailLoudlyWhenHostPort5454IsAlreadyOccupied() {
		// The occupied half of the port pairing: run the real AppHost against an
		// ACTIVE listener on 5454 and require a loud, self-caused failure. The
		// paired test ItShouldNotMistakeTheKill9ClosingResidueOn5454ForAnOccupiedPort
		// proves the opposite direction: a CLOSING residue (no listener) must not
		// fail. Together they pin the SO_REUSEADDR semantics: no false negative,
		// no false positive.
		//
		// Issue #1926 point 2: this test used to run the AppHost in BOOT mode (no
		// --preflight-only flag) and rely on DCP's bind error to fail loud.
		// Removing the preflight CALL — commenting out
		//   if (!HostPort5454IsFree()) { FailLoudlyOnOccupiedPort(); }
		// — then compiles cleanly, but the boot path runs DCP/docker for ~5 minutes
		// before DCP's silent 'address already in use' proxy log (internal to DCP,
		// never on the console) ever manifests as a non-zero exit. A 5-minute guard
		// is one the next person optimizes away. The fix exercises --preflight-only
		// directly — that mode owns its own probe call, so removing the boot-path
		// call OR the --preflight-only call both cause this test to fail FAST (the
		// --preflight-only branch prints 'free' without probing, and the boot path
		// is not reached).
		//
		// Occupancy: bind 127.0.0.1:5454 in-process — exactly the address DCP's
		// postgres proxy binds (its own error says 'listen tcp 127.0.0.1:5454:
		// bind: address already in use'). No docker dependency, works on CI
		// runners. If the port is already occupied on a dev machine (the normal
		// case: a leftover local dev Postgres), the bind fails and we use the
		// existing occupier — the AppHost must fail the same way for ANY
		// occupier, so the test stays valid.
		try {
			var listener = new TcpListener(IPAddress.Loopback, AppHostOrchestrationGuardSpec._HostPort);
			listener.Start();
			this._Occupier = listener;
		} catch (SocketException) {
			// 5454 already occupied by a real process — equally valid evidence.
		}

		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;
		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var run = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(2),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty,
				"--", "--preflight-only"]
		);

		run.ExitedOnItsOwn.Should().BeTrue(
			"with 5454 occupied the AppHost must fail on its own, fast — not run "
				+ "until the timeout kills it"
		);
		run.ExitCode.Should().Be(
			1,
			$"a non-zero exit is the loud half; actual exit code {run.ExitCode}"
		);
		var tailStart = Math.Max(0, run.Console.Length - 800);
		AppHostOrchestrationGuardSpec._PortGuardMessage().IsMatch(run.Console).Should().BeTrue(
			"the console must name the cause in plain words: port 5454 is already "
				+ "in use and what to do about it. The bare DCP "
				+ "'address already in use' proxy log is internal to DCP and never "
				+ "reaches the console — that silence is the round-3 finding. "
				+ $"Console tail: …{run.Console[tailStart..]}"
		);
	}

	[Fact]
	public async Task ItShouldNotMistakeTheKill9ClosingResidueOn5454ForAnOccupiedPort() {
		// The free half of the port pairing. The DCP postgres proxy (Go
		// net.Listen) binds 127.0.0.1:5454 WITH SO_REUSEADDR. After a hard kill
		// (kill -9, crash, DCP teardown with open proxy connections) the proxy's
		// accepted socket lingers bound on 127.0.0.1:5454 — FIN-WAIT-2 for up to
		// tcp_fin_timeout (~60s) — and a plain bind WITHOUT SO_REUSEADDR fails
		// with errno 98 (Address already in use). A pre-flight without reuse
		// therefore blocks a perfectly healthy restart (the crash-loop dev
		// flow) and prints the misleading 'stop the container listening on 5454'
		// action while no listener exists (round-4 reviewer finding, kernel demo
		// measured: fresh plain bind -> EADDRINUSE, with SO_REUSEADDR -> OK).
		//
		// This test reproduces that residue against the REAL pre-flight: it
		// spawns the AppHost's own --hold-port-5454 mode (which binds exactly
		// like DCP: SO_REUSEADDR, one accepted connection), SIGKILLs the whole
		// process tree, keeps the client side open, and runs the boot path's
		// own probe via --preflight-only. The paired halves are both executed:
		//  * --plain-bind-preflight (a faithful plain bind — no SO_REUSEADDR;
		//    .NET's managed Socket.Bind() sets SO_REUSEADDR by default on Linux,
		//    strace-verified, so the guard-only raw libc variant is the only way
		//    to reproduce the reviewer's measured state) must exit 1 with the
		//    loud 'port occupied' diagnosis — the FALSE POSITIVE this fix
		//    removes. That is the RED half.
		//  * the shipped probe (explicit SO_REUSEADDR, matching DCP) must exit 0
		//    and report the port FREE. That is the GREEN half.
		// ItShouldFailLoudlyWhenHostPort5454IsAlreadyOccupied proves an ACTIVE
		// listener still fails loudly in both halves: no false negative in
		// exchange for the fix.
		await AppHostOrchestrationGuardSpec._AppHostBuild.Value;
		await using var residue = await AppHostOrchestrationGuardSpec._SpawnKill9ResidueAsync();

		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var plainRun = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty, "--preflight-only", "--plain-bind-preflight"]
		);
		var shippedRun = await AppHostOrchestrationGuardSpec._RunAppHostAsync(
			repoRoot,
			TimeSpan.FromMinutes(5),
			["run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty, "--preflight-only"]
		);

		// RED half: the reviewer's measured kernel hazard, executed through the
		// real pre-flight with SO_REUSEADDR dropped.
		plainRun.ExitedOnItsOwn.Should().BeTrue("the plain-bind pre-flight must finish on its own");
		plainRun.ExitCode.Should().Be(
			1,
			"a plain bind (no SO_REUSEADDR) against the post-crash closing residue on "
				+ "127.0.0.1:5454 fails with errno 98 — the false positive the round-4 "
				+ "finding measured: the pre-flight blocks a perfectly healthy restart "
				+ "and tells the user to stop a container that does not exist. This is "
				+ "the RED half of the paired proof. "
				+ $"Actual exit: {plainRun.ExitCode}. Console: {plainRun.Console}"
		);
		var plainTailStart = Math.Max(0, plainRun.Console.Length - 800);
		AppHostOrchestrationGuardSpec._PortGuardMessage().IsMatch(plainRun.Console).Should().BeTrue(
			"the false positive must also print the misleading 'occupied' diagnosis "
				+ "(that is exactly what misleads the user); "
				+ $"Console tail: …{plainRun.Console[plainTailStart..]}"
		);

		// GREEN half: the shipped probe (SO_REUSEADDR, DCP semantics).
		shippedRun.ExitedOnItsOwn.Should().BeTrue(
			"the shipped pre-flight must finish on its own, fast — not sit until the budget kills it"
		);
		shippedRun.ExitCode.Should().Be(
			0,
			"with only the post-crash closing residue on 127.0.0.1:5454 and NO active "
				+ "listener, the shipped pre-flight (SO_REUSEADDR, mirroring the DCP "
				+ "proxy) must report the port FREE — the GREEN half of the paired "
				+ "proof. Pair: ItShouldFailLoudlyWhenHostPort5454IsAlreadyOccupied "
				+ "proves an active listener still fails loudly. "
				+ $"Actual exit: {shippedRun.ExitCode}. Console: {shippedRun.Console}"
		);
		shippedRun.Console.Should().Contain(
			"preflight: free",
			"the free diagnosis must be named in the console"
		);
	}

	private static async Task<Kill9Residue> _SpawnKill9ResidueAsync() {
		var repoRoot = AppHostOrchestrationGuardSpec._FindRepoRoot();
		var process = new Process {
			StartInfo = {
				FileName = "dotnet",
				WorkingDirectory = repoRoot,
				UseShellExecute = false,
				RedirectStandardOutput = true,
				RedirectStandardError = true,
			}
		};
		foreach (var argument in new[] {
			"run", "--project", "apps/apphost", "--no-build", AppHostOrchestrationGuardSpec._OpenApiSkipBuildProperty, "--", "--hold-port-5454"
		}) {
			process.StartInfo.ArgumentList.Add(argument);
		}

		var accepted = new TaskCompletionSource(
			TaskCreationOptions.RunContinuationsAsynchronously
		);
		var console = new StringBuilder();
		void AppendOutput(object? sender, DataReceivedEventArgs args) {
			if (args.Data is null) {
				return;
			}
			lock (console) {
				console.AppendLine(args.Data);
			}
			if (args.Data.Contains("hold-port-5454: accepted", StringComparison.Ordinal)) {
				accepted.TrySetResult();
			}
		}

		process.OutputDataReceived += AppendOutput;
		process.ErrorDataReceived += AppendOutput;
		process.Start().Should().BeTrue("dotnet must be available to spawn the --hold-port-5454 child");
		process.BeginOutputReadLine();
		process.BeginErrorReadLine();

		TcpClient client = new();
		try {
			await AppHostOrchestrationGuardSpec._ConnectToHoldPortAsync(process, client, console);
			// The connect can be served by a THIRD-PARTY occupier's backlog while
			// our child is exiting on a failed bind (an active listener on a dev
			// machine). Discriminate by racing the accept marker against the
			// child's exit, with an outer budget so a marker that never arrives
			// cannot hang: unanalyzable input fails loudly, never as a bare
			// timeout or a silent wait.
			var childExit = process.WaitForExitAsync(CancellationToken.None);
			var completed = await Task.WhenAny(accepted.Task, childExit)
				.WaitAsync(TimeSpan.FromSeconds(20));

			if (completed == childExit) {
				string tail;
				lock (console) {
					tail = AppHostOrchestrationGuardSpec._ConsoleTail(console.ToString());
				}
				throw new InvalidOperationException(
					"the --hold-port-5454 child exited before accepting the connection "
						+ $"(exit {process.ExitCode}) — an active listener probably occupies "
						+ $"127.0.0.1:5454, so the post-crash residue cannot be reproduced on "
						+ $"this machine. Free the port and re-run. Console tail: {tail}"
				);
			}

			_ = completed; // the marker — the child has accepted.

			// SIGKILL the whole tree (dotnet run -> the AppHost process). The
			// accepted socket dies with the process and lingers bound as the
			// FIN-WAIT-2 orphan — the residue a killed DCP proxy leaves behind.
			process.Kill(entireProcessTree: true);
			await process.WaitForExitAsync(CancellationToken.None);
			// Let the kernel run the close handshake: FIN sent, ACK received,
			// the 5454 side parked in FIN-WAIT-2. The CLIENT STAYS OPEN: closing
			// it would send the peer FIN that moves the orphan to TIME_WAIT.
			await Task.Delay(TimeSpan.FromMilliseconds(800));
		} catch (TimeoutException) {
			string tail;
			lock (console) {
				tail = AppHostOrchestrationGuardSpec._ConsoleTail(console.ToString());
			}
			client.Dispose();
			await AppHostOrchestrationGuardSpec._KillAndReapAsync(process);
			throw new TimeoutException(
				"the --hold-port-5454 child neither accepted nor exited within 20s — "
					+ $"unanalysable state, refusing to guess. Console tail: {tail}"
			);
		} catch (Exception) {
			client.Dispose();
			await AppHostOrchestrationGuardSpec._KillAndReapAsync(process);
			throw;
		}

		return new Kill9Residue(process, client);
	}

	private static async Task _ConnectToHoldPortAsync(
		Process process,
		TcpClient client,
		StringBuilder console
	) {
		using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
		while (!cts.IsCancellationRequested) {
			if (process.HasExited) {
				string tail;
				lock (console) {
					tail = AppHostOrchestrationGuardSpec._ConsoleTail(console.ToString());
				}
				throw new InvalidOperationException(
					"the --hold-port-5454 child exited before listening on 127.0.0.1:5454 "
						+ $"(exit {process.ExitCode}) — an active listener probably occupies "
						+ $"the port. Console tail: {tail}"
				);
			}

			try {
				await client.ConnectAsync(IPAddress.Loopback, AppHostOrchestrationGuardSpec._HostPort, cts.Token);
				return;
			} catch (OperationCanceledException) when (cts.IsCancellationRequested) {
				// Fall through to the timeout message below.
			} catch (SocketException) {
				await Task.Delay(200, cts.Token);
			}
		}

		throw new TimeoutException(
			"the --hold-port-5454 child never started listening on 127.0.0.1:5454 within 30s"
		);
	}

	private static async Task _KillAndReapAsync(Process process) {
		try {
			if (!process.HasExited) {
				process.Kill(entireProcessTree: true);
			}
			await process.WaitForExitAsync(CancellationToken.None);
		} catch (InvalidOperationException) {
			// Kill races (process already gone) are fine; disposal reaps.
		} finally {
			process.Dispose();
		}
	}

	private static async Task<AppHostRun> _RunAppHostAsync(
		string repoRoot,
		TimeSpan budget,
		string[] dotnetArguments
	) {
		using var cts = new CancellationTokenSource(budget);
		var console = new StringBuilder();
		var process = new Process {
			StartInfo = {
				FileName = "dotnet",
				WorkingDirectory = repoRoot,
				UseShellExecute = false,
				RedirectStandardOutput = true,
				RedirectStandardError = true,
			}
		};
		foreach (var argument in dotnetArguments) {
			process.StartInfo.ArgumentList.Add(argument);
		}

		// Inherited by the whole child tree, including the API build's
		// GenerateTranslationKeys `dotnet run` (MSBuild reads environment variables
		// as properties): no nested build may attach to a reusable MSBuild node left
		// behind by an earlier build in the same job, and every compiler in the tree
		// runs without the shared VBCSCompiler handshake.
		process.StartInfo.Environment["MSBUILDDISABLENODEREUSE"] = "1";
		process.StartInfo.Environment["UseSharedCompilation"] = "false";

		void AppendOutput(object? sender, DataReceivedEventArgs args) {
			if (args.Data is not null) {
				lock (console) {
					console.AppendLine(args.Data);
				}
			}
		}

		process.OutputDataReceived += AppendOutput;
		process.ErrorDataReceived += AppendOutput;
		process.Start().Should().BeTrue("dotnet must be available to run the AppHost");
		process.BeginOutputReadLine();
		process.BeginErrorReadLine();

		var startedAt = DateTime.UtcNow;
		// dotnet run does NOT forward the token: poll for the budget instead so
		// the kill is explicit and the test can distinguish "exited on its own"
		// from "the budget killed it".
		using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
		var exitedOnItsOwn = false;
		try {
			while (await timer.WaitForNextTickAsync(cts.Token)) {
				if (process.HasExited) {
					exitedOnItsOwn = true;
					break;
				}
			}
		} catch (OperationCanceledException) {
			// Budget exhausted — fall through and kill below.
		}

		var exitCode = -1;
		try {
			if (!exitedOnItsOwn) {
				process.Kill(entireProcessTree: true);
			}

			// Drain whatever the process emitted on its way out.
			await process.WaitForExitAsync(CancellationToken.None);
			exitCode = process.ExitCode;
			process.Dispose();
		} catch (Exception) {
			// Kill races (process already gone) are fine; the assertions below
			// report the real outcome either way.
		}

		string consoleText;
		lock (console) {
			consoleText = console.ToString();
		}

		return new AppHostRun(
			exitCode,
			consoleText,
			exitedOnItsOwn && (DateTime.UtcNow - startedAt) < budget
		);
	}

	private static string _ConsoleTail(string console) {
		var tailStart = Math.Max(0, console.Length - 800);
		return console[tailStart..];
	}

	// A named volume mount on the postgres resource: type=Volume with a
	// NON-EMPTY source (Aspire names the volume; an anonymous mount would print
	// source= right after the prefix).
	[GeneratedRegex("^mount postgres type=Volume source=\\S+ ", RegexOptions.Multiline)]
	private static partial Regex _NamedPostgresVolumeMount();

	// The guard must name the port AND the DCP symptom AND the concrete next
	// action (stop the occupier / pick another port). The console message is
	// one block, so the regex window is wide.
	[GeneratedRegex(
		"5454[\\s\\S]{0,1200}address already in use[\\s\\S]{0,1200}dotnet run --project apps/apphost"
	)]
	private static partial Regex _PortGuardMessage();

	// Detects "127.0.0.1:5454" preceded by an alphanumeric — a missing space
	// between the diagnostic word and the address. The negative assertion is
	// "this regex must NOT match the console", not "the message must equal X":
	// a legitimate wording rephrase ('if' -> 'whether') stays GREEN, an
	// alphanumeric glued to the address stays RED. Word-boundary-based: a
	// real word break between word text and "1" of the address is exactly
	// what matters.
	[GeneratedRegex(@"[A-Za-z0-9]127\.0\.0\.1:5454")]
	private static partial Regex _HostPort5454DetachedFromPrecedingText();

	// Walk further up for the repo root containing justfile (AppHost paths are
	// repo-root-relative). Same convention as CanaryProbeContainmentSpec.
	private static string _FindRepoRoot() {
		var current = new DirectoryInfo(AppContext.BaseDirectory);

		while (current is not null) {
			if (File.Exists(Path.Combine(current.FullName, "justfile"))) {
				return current.FullName;
			}

			current = current.Parent;
		}

		throw new InvalidOperationException(
			"Could not locate the repo root (justfile) above "
				+ AppContext.BaseDirectory
		);
	}

	// The residue child: the killed --hold-port-5454 process and the client
	// connection that must stay OPEN (closing it would move the orphan from
	// FIN-WAIT-2 to TIME_WAIT before the pre-flight runs).
	private sealed class Kill9Residue(Process process, TcpClient client) : IAsyncDisposable {
		public async ValueTask DisposeAsync() {
			client.Dispose();
			await _KillAndReapAsync(process);
		}
	}

	private sealed record AppHostRun(int ExitCode, string Console, bool ExitedOnItsOwn);
}
