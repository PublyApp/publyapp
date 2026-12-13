using System.Diagnostics;
using System.Text.Json;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Diagnostics;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// Pins the OpenAPI document contract: <c>openapi:generate</c> must produce, from the
/// endpoint graph alone, exactly the committed <c>apps/api/openapi.json</c>. The drift gate
/// (CI and <c>just ci-spec-drift</c>) runs <c>pnpm openapi:generate</c> and then
/// <c>git diff</c>; if the command wrote a different document the gate would be red on
/// every run, and if it silently skipped writing the gate would pass against a stale
/// artifact.
/// <para>
/// The writer is exercised through the REAL entry (<see cref="Program.Main"/>) and once as
/// a child process with no runtime environment at all, so "no database, no key ring, no
/// fake secret" is proven rather than assumed. The package script and its cross-platform
/// entry point are pinned too: a script that stops dispatching the command would make the
/// CI drift step vacuous.
/// </para>
/// <para>
/// Also pins the build-time regeneration added by the owner change: an incremental
/// MSBuild target runs the just-built assembly's own command after Build (never in
/// <c>Configuration=Test</c>), so the committed document follows the API surface without
/// the old ApiDescription.Server generator, a host boot or runtime configuration. The
/// target itself is EXECUTED here, and its document compared with the committed one, so a
/// clause that silently skips it reddens the suite instead of leaving it green.
/// </para>
/// </summary>
public sealed class OpenApiDriftGateGuardSpec {
	private const string _ApiCsprojRelativePath = "apps/api/PublyApp.Api.csproj";
	private const string _PackageJsonRelativePath = "package.json";
	private const string _OpenApiGenerateScriptRelativePath =
		"packages/scripts-ts/src/openapi-generate.ts";

	[Fact]
	public async Task ItShouldWriteTheCommittedDocumentThroughProgramMain() {
		var generatedPath = OpenApiDriftGateGuardSpec._NewTempDocumentPath();
		var previous = Environment.GetEnvironmentVariable(OpenApiDocumentCli.GenerateFlagName);

		try {
			Environment.SetEnvironmentVariable(OpenApiDocumentCli.GenerateFlagName, "1");

			await Program.Main([OpenApiDocumentCli.CommandName, generatedPath]);

			await OpenApiDriftGateGuardSpec._AssertMatchesCommitted(generatedPath);
		} finally {
			Environment.SetEnvironmentVariable(OpenApiDocumentCli.GenerateFlagName, previous);
			OpenApiDriftGateGuardSpec._DeleteIfPresent(generatedPath);
		}
	}

	[Fact]
	public async Task ItShouldGenerateWithNoRuntimeEnvironmentAndNoDatabase() {
		// "No environment" means the child sees no AppEnvironment variable at all (no
		// connection string, no master key, no ASPNETCORE_ENVIRONMENT, no .env.development
		// load); the only deliberate entry is the command's own opt-in. Postgres is absent
		// by construction: with no connection string a stray DB read would throw instead of
		// silently succeeding against the test container.
		// The child also runs from a temp directory OUTSIDE the repository, because the
		// dotenv loader walks upward from the working directory: a regression that
		// reintroduced AppEnvironment.Initialize() must not find a developer's
		// .env.development and pass.
		var generatedPath = OpenApiDriftGateGuardSpec._NewTempDocumentPath();
		var workingDirectory = Directory.CreateTempSubdirectory(
			"publyapp-openapi-cwd-"
		).FullName;

		try {
			var (exitCode, stdout, stderr) = CanaryBootLogCli.RunBootProcess(
				[OpenApiDocumentCli.CommandName, generatedPath],
				new Dictionary<string, string> {
					[OpenApiDocumentCli.GenerateFlagName] = "1",
				},
				inheritEnvironment: false,
				workingDirectory: workingDirectory
			);

			exitCode.Should().Be(
				0,
				"generation must not need any runtime configuration, a database or the key "
					+ $"ring; stdout:\n{stdout}\nstderr:\n{stderr}"
			);
			await OpenApiDriftGateGuardSpec._AssertMatchesCommitted(generatedPath);
		} finally {
			OpenApiDriftGateGuardSpec._DeleteIfPresent(generatedPath);
			Directory.Delete(workingDirectory, recursive: true);
		}
	}

	[Fact]
	public void ItShouldRefuseGenerationWithoutTheExplicitOptIn() {
		var generatedPath = OpenApiDriftGateGuardSpec._NewTempDocumentPath();

		try {
			var (exitCode, stdout, stderr) = CanaryBootLogCli.RunBootProcess(
				[OpenApiDocumentCli.CommandName, generatedPath],
				new Dictionary<string, string>(),
				inheritEnvironment: false
			);

			exitCode.Should().Be(
				ExplicitOptIn.RejectedExitCode,
				"a deployed container that accidentally carries the argument must die "
					+ "loudly instead of writing a file and exiting 0 with no host; "
					+ $"stdout:\n{stdout}\nstderr:\n{stderr}"
			);
			stderr.Should().Contain(
				OpenApiDocumentCli.GenerateFlagName,
				"the refusal must name the exact flag the entry point sets; "
					+ $"stdout:\n{stdout}\nstderr:\n{stderr}"
			);
			File.Exists(generatedPath).Should().BeFalse(
				"a refused command must not write the document"
			);
		} finally {
			OpenApiDriftGateGuardSpec._DeleteIfPresent(generatedPath);
		}
	}

	[Theory]
	[InlineData("--help")]
	[InlineData("")]
	public void ItShouldRejectAnOptionOrBlankWhereTheOutputPathBelongs(string outputArgument) {
		// The regression wrote a file literally named `--help` and exited 0, which looks
		// like a successful generation to a tooling caller.
		var workingDirectory = Directory.CreateTempSubdirectory(
			"publyapp-openapi-args-"
		).FullName;

		try {
			var (exitCode, stdout, stderr) = CanaryBootLogCli.RunBootProcess(
				[OpenApiDocumentCli.CommandName, outputArgument],
				new Dictionary<string, string> {
					[OpenApiDocumentCli.GenerateFlagName] = "1",
				},
				inheritEnvironment: false,
				workingDirectory: workingDirectory
			);

			exitCode.Should().Be(
				OpenApiDocumentCli.UsageExitCode,
				"a malformed command line must fail loudly instead of writing a path; "
					+ $"stdout:\n{stdout}\nstderr:\n{stderr}"
			);
			stderr.Should().Contain(
				"Usage:",
				$"the refusal must show the accepted shape; stderr:\n{stderr}"
			);
			File.Exists(Path.Combine(workingDirectory, outputArgument)).Should().BeFalse(
				"the option must never be reinterpreted as an output file"
			);
		} finally {
			Directory.Delete(workingDirectory, recursive: true);
		}
	}

	[Fact]
	public void ItShouldRejectMoreThanOneOutputPath() {
		var generatedPath = OpenApiDriftGateGuardSpec._NewTempDocumentPath();

		try {
			var (exitCode, stdout, stderr) = CanaryBootLogCli.RunBootProcess(
				[OpenApiDocumentCli.CommandName, generatedPath, "--force"],
				new Dictionary<string, string> {
					[OpenApiDocumentCli.GenerateFlagName] = "1",
				},
				inheritEnvironment: false
			);

			exitCode.Should().Be(
				OpenApiDocumentCli.UsageExitCode,
				"trailing arguments used to be ignored while the command reported success; "
					+ $"stdout:\n{stdout}\nstderr:\n{stderr}"
			);
			File.Exists(generatedPath).Should().BeFalse(
				"a rejected invocation must not write the document"
			);
		} finally {
			OpenApiDriftGateGuardSpec._DeleteIfPresent(generatedPath);
		}
	}

	[Fact]
	public void ItShouldKeepThePackageScriptOnTheGatedEntryPoint() {
		var repoRoot = AppEnvironment.FindRepoRoot(AppContext.BaseDirectory);
		var packageJsonPath = Path.Combine(
			repoRoot,
			OpenApiDriftGateGuardSpec._PackageJsonRelativePath
		);
		using var packageJson = JsonDocument.Parse(File.ReadAllText(packageJsonPath));
		var script = packageJson.RootElement
			.GetProperty("scripts")
			.GetProperty("openapi:generate")
			.GetString();

		script.Should().NotBeNull(
			"`pnpm openapi:generate` is the CI drift gate's writer"
		);
		// pnpm runs package scripts through cmd.exe on Windows, where a POSIX
		// `VAR=... command` prefix is an unknown command. The package script must spawn
		// the cross-platform entry, and the entry must inject the flag itself.
		script.Should().Contain(
			OpenApiDriftGateGuardSpec._OpenApiGenerateScriptRelativePath,
			"the package script must run the TypeScript entry point on every platform"
		);
		script.Should().NotContain(
			$"{OpenApiDocumentCli.GenerateFlagName}=",
			"an inline shell assignment is not portable to cmd.exe"
		);

		var entryScript = File.ReadAllText(
			Path.Combine(
				repoRoot,
				OpenApiDriftGateGuardSpec._OpenApiGenerateScriptRelativePath
			)
		);
		entryScript.Should().Contain(
			OpenApiDocumentCli.CommandName,
			"the entry point must dispatch the real command; a script that exits 0 without "
				+ "writing makes `git diff --exit-code` vacuously clean"
		);
		entryScript.Should().Contain(
			OpenApiDocumentCli.GenerateFlagName,
			"the command is hard-gated, so the sanctioned entry point must set the flag"
		);
		entryScript.Should().Contain(
			"PublyApp.Api.csproj",
			"the entry point must run the API host that owns the endpoint graph"
		);
		entryScript.Should().Contain(
			"PublyAppGenerateOpenApi=false",
			"the explicit command builds then runs the assembly, so the build's own "
				+ "generation target must be disabled there: both writing the same document "
				+ "would serialize it twice"
		);
	}

	[Fact]
	public void ItShouldPinThePostBuildTargetContractInTheCsproj() {
		var csproj = OpenApiDriftGateGuardSpec._ReadApiCsproj();

		csproj.Should().NotContain(
			"Microsoft.Extensions.ApiDescription.Server",
			"the old build-time generator booted the app and needed its package; the "
				+ "replacement runs the just-built assembly's own command instead"
		);
		csproj.Should().NotContain(
			"OpenApiGenerateDocuments",
			"the ApiDescription.Server property is gone; generation is a target with a "
				+ "single opt-out property"
		);
		csproj.Should().NotContain(
			"RenameOpenApiDocument",
			"the command writes the committed path directly, so no rename step is needed"
		);
		csproj.Should().Contain(
			"Name=\"GenerateOpenApiDocument\"",
			"a plain `dotnet build` must keep the committed document in sync with the API "
				+ "surface again (owner change, #2561)"
		);
		csproj.Should().Contain(
			"AfterTargets=\"Build\"",
			"the document must be regenerated after the assembly exists, not before it"
		);
		csproj.Should().Contain(
			"Inputs=\"$(TargetPath)\"",
			"the target must be incremental on the API assembly so a no-change build "
				+ "skips it"
		);
		csproj.Should().Contain(
			"Outputs=\"$(OpenApiDocumentFile)\"",
			"the document is the target's output; without it the up-to-date check has "
				+ "nothing to compare against"
		);
		csproj.Should().Contain(
			"EnvironmentVariables=\"PUBLYAPP_OPENAPI_GENERATE=1\"",
			"the command is hard-gated, so the build Exec must set the opt-in for itself"
		);
		csproj.Should().Contain(
			"'$(Configuration)' != 'Test'",
			"the integration suite builds this project in Test; generation must never run "
				+ "there"
		);
		csproj.Should().Contain(
			"PublyAppGenerateOpenApi=false",
			"contexts that must not write the file need a single documented opt-out"
		);
	}

	[Fact]
	public async Task ItShouldRegenerateTheDocumentThroughThePostBuildTarget() {
		var repoRoot = AppEnvironment.FindRepoRoot(AppContext.BaseDirectory);
		var generatedPath = OpenApiDriftGateGuardSpec._NewTempDocumentPath();

		try {
			// Point the target's input at the API assembly this test host already loaded
			// (the suite builds it in Configuration=Test), so the assertion does not
			// depend on a separate Release build existing on the machine. Invoking the
			// target directly with Configuration=Release exercises its name, incremental
			// Inputs/Outputs, Exec command, opt-in and the condition that must let the
			// Docker `dotnet publish -c Release` path through; the Debug path is the same
			// condition, exercised by CI's `dotnet build PublyApp.slnx` and every local
			// build. ItShouldPinThePostBuildTargetContractInTheCsproj pins the
			// AfterTargets="Build" wiring and the Configuration=Test exclusion by text.
			var (exitCode, output) = await OpenApiDriftGateGuardSpec._RunDotnetAsync(
				repoRoot,
				[
					"msbuild",
					OpenApiDriftGateGuardSpec._ApiCsprojRelativePath,
					"-t:GenerateOpenApiDocument",
					"-nologo",
					"-nodeReuse:false",
					"-p:Configuration=Release",
					$"-p:OpenApiDocumentFile={generatedPath}",
					$"-p:TargetPath={typeof(Program).Assembly.Location}",
				]
			);

			exitCode.Should().Be(
				0,
				"the post-build target must run the just-built assembly and write the "
					+ $"document; output:\n{output}"
			);
			File.Exists(generatedPath).Should().BeTrue(
				"the target's Exec must write the document it declares as Outputs; a "
					+ $"clause that silently skips the target must redden this test; output:\n{output}"
			);
			await OpenApiDriftGateGuardSpec._AssertMatchesCommitted(generatedPath);
		} finally {
			OpenApiDriftGateGuardSpec._DeleteIfPresent(generatedPath);
		}
	}

	private static async Task<(int ExitCode, string Output)> _RunDotnetAsync(
		string repoRoot,
		string[] arguments
	) {
		var startInfo = new ProcessStartInfo {
			FileName = "dotnet",
			WorkingDirectory = repoRoot,
			UseShellExecute = false,
			RedirectStandardOutput = true,
			RedirectStandardError = true,
		};
		foreach (var argument in arguments) {
			startInfo.ArgumentList.Add(argument);
		}
		// A test-owned node: never attach to the long-lived MSBuild/compiler servers the
		// surrounding build already runs (same stance as the AppHost guard).
		startInfo.Environment["MSBUILDDISABLENODEREUSE"] = "1";

		var timeout = TimeSpan.FromMinutes(5);
		var result = await ProcessRunner.RunAsync(startInfo, timeout);
		if (result.TimedOut) {
			throw new TimeoutException(
				$"dotnet {string.Join(' ', arguments)} did not finish within "
					+ $"{timeout.TotalSeconds:0}s."
			);
		}

		return (result.ExitCode, result.Stdout + result.Stderr);
	}

	private static async Task _AssertMatchesCommitted(string generatedPath) {
		(await File.ReadAllBytesAsync(generatedPath)).Should().Equal(
			await OpenApiDocumentHelper.ReadCommittedBytesAsync(),
			"`pnpm openapi:generate` is the drift gate's writer: it must reproduce the "
				+ "committed document byte for byte, including key order, indentation, LF "
				+ "line endings and the absence of a trailing newline"
		);
	}

	private static string _NewTempDocumentPath() {
		return Path.Combine(
			Path.GetTempPath(),
			$"publyapp-openapi-{Guid.NewGuid():N}.json"
		);
	}

	private static void _DeleteIfPresent(string path) {
		if (File.Exists(path)) {
			File.Delete(path);
		}
	}

	private static string _ReadApiCsproj() {
		var repoRoot = AppEnvironment.FindRepoRoot(AppContext.BaseDirectory);
		var path = Path.Combine(repoRoot, OpenApiDriftGateGuardSpec._ApiCsprojRelativePath);

		File.Exists(path).Should().BeTrue(
			"the API project file moved — reconcile the guard path, do not let the "
				+ "scan silently narrow"
		);

		return File.ReadAllText(path);
	}
}
