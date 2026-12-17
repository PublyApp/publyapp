using System.Text.RegularExpressions;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>
/// Build/environment completeness guard (hotfix for the develop-red regression from
/// #1239): <c>AppEnvironment.Initialize()</c> requires
/// <c>SOCIAL_ACCOUNTS_MASTER_KEY</c>, but every non-dev entrypoint that boots the app
/// must supply it — including the Dockerfile's <c>build</c> stage, whose env the
/// migrations bundle inherits, and the front-e2e stack's api/migrate containers. When
/// the Dockerfile missed the variable, <c>Build e2e images</c> failed on every develop
/// push, and nothing caught it locally. Publish/doc-gen does not boot the app, so it
/// needs none of this (see <c>apps/api/PublyApp.Api.csproj</c>).
///
/// This spec enumerates the REQUIRED variable set from the real
/// <c>AppEnvironment.cs</c> source (every <c>_GetRequiredString</c>/<c>_GetRequiredInt</c>
/// argument, plus the Production-gated <c>TRUSTED_PROXY_CIDRS</c>) instead of a
/// hand-copied list, so adding a required variable without teaching the build surfaces
/// about it fails here first. It asserts each required variable appears in:
/// - <c>apps/api/Dockerfile</c> — in EVERY <c>ASPNETCORE_ENVIRONMENT=Production</c>
///   block. Since #2575 one ENV block in the <c>sources</c> stage serves the migrations
///   stage through <c>compiled</c> (the only build-time stage that boots the app
///   under Production); publish/doc-gen stops before <c>AppEnvironment.Initialize</c>. Since
///   #1294 this is asserted PER BLOCK, not by a file-wide occurrence count: “appears
///   ≥ 2 times” stayed green even when a new third Production block omitted the
///   variable entirely — exactly the defect class this guard exists for;
/// - <c>apps/front/docker-compose.test.yml</c> — the e2e stack's shared api/migrate
///   runtime environment anchor;
/// - <c>docs/deployment/first-deploy-runbook.md</c> — the operator's REQUIRED table.
///
/// <c>TRUSTED_PROXY_CIDRS</c> is appended explicitly: it is technically
/// <c>GetOptional*</c> (loopback default) but validator-rejected when absent for a
/// Production api role, and every guarded surface already pins it for exactly that
/// reason.
///
/// The extractor itself is pinned by
/// <see cref="ItShouldExtractTheKnownRequiredSetFailClosed"/> so a refactor of
/// AppEnvironment that silences the regex turns the whole guard red instead of letting
/// the surface checks pass vacuously — a guard must be able to detect its intended
/// defect.
/// </summary>
public sealed partial class AppEnvironmentBuildEnvCompletenessSpec {
	private const string _PlaceholderMasterKey =
		"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

	// Optional-by-code but Production-required-for-api (validator gate); every booting
	// non-dev surface that pins APP_ROLE pins this too, so it joins the guarded set.
	private static readonly string[] _AdditionalSurfacesVariables = ["TRUSTED_PROXY_CIDRS"];

	private static string _FindRepoFileText(params string[] relativeParts) {
		var relativePath = Path.Combine(relativeParts);
		var path = AppEnvironment.FindFileUpwards(
			relativePath,
			AppContext.BaseDirectory
		);
		if (path is null) {
			throw new InvalidOperationException(
				$"Could not locate '{relativePath}' above the test output directory; "
					+ "if the file moved, update this guard."
			);
		}

		return File.ReadAllText(path);
	}

	[GeneratedRegex(
		"GetRequired(?:String|Int)\\(\\s*(?:nameof\\((?:(?:AppEnvironment|this)\\.)?([A-Za-z_][A-Za-z0-9_]*)\\)|\"([A-Za-z_][A-Za-z0-9_]*)\")"
	)]
	private static partial Regex _RequiredReaderRegex();

	/// <summary>
	/// Splits a Dockerfile into the env blocks that follow an
	/// <c>ASPNETCORE_ENVIRONMENT=Production</c> marker line: the marker line itself plus
	/// every following line until one stops ending in a backslash continuation.
	/// </summary>
	internal static IReadOnlyList<string> SplitProductionBlocks(string dockerfile) {
		var blocks = new List<string>();
		List<string>? current = null;

		foreach (var line in dockerfile.Split('\n')) {
			if (line.Contains("ASPNETCORE_ENVIRONMENT=Production", StringComparison.Ordinal)) {
				if (current is not null) {
					blocks.Add(string.Join("\n", current));
				}

				current = [line];
			} else if (current is not null) {
				current.Add(line);
				if (!line.TrimEnd('\r').EndsWith('\\')) {
					blocks.Add(string.Join("\n", current));
					current = null;
				}
			}
		}

		if (current is not null) {
			blocks.Add(string.Join("\n", current));
		}

		return blocks;
	}

	/// <summary>
	/// Returns one human-readable “block N is missing X” entry per (block, required
	/// variable) pair the block does not satisfy. Shared verbatim by the green theory
	/// and the red scratch-block proof so they cannot drift apart.
	/// </summary>
	internal static IReadOnlyList<string> CollectMissingVariablesPerProductionBlock(
		string dockerfile,
		IReadOnlyList<string> variableNames
	) {
		var violations = new List<string>();
		var blocks = AppEnvironmentBuildEnvCompletenessSpec.SplitProductionBlocks(dockerfile);

		for (var index = 0; index < blocks.Count; index++) {
			foreach (var name in variableNames) {
				if (!blocks[index].Contains(name, StringComparison.Ordinal)) {
					violations.Add($"block {index + 1} is missing {name}");
				}
			}
		}

		return violations;
	}

	/// <summary>
	/// Appends a plausible THIRD Production env block to <paramref name="dockerfile"/>
	/// that carries every required variable EXCEPT <paramref name="omittedVariable"/>
	/// (drawn from the live extractor, so it never drifts as AppEnvironment evolves).
	/// Used by the red-proof to demonstrate the guard detects the defect it exists for.
	/// </summary>
	private static string _AppendScratchThirdProductionBlockOmitting(
		string dockerfile,
		string omittedVariable
	) {
		var lines = new List<string> {
			"RUN cd apps/api \\",
			"\t&& ASPNETCORE_ENVIRONMENT=Production \\",
			"\tDOTNET_ENVIRONMENT=Production \\",
			"\tAPP_ROLE=api \\",
		};

		lines.AddRange(AppEnvironmentBuildEnvCompletenessSpec._CollectRequiredSurfaceVariables()
			.Where(name => name != omittedVariable)
			.Select(name => $"\t{name}=\"scratch-placeholder\" \\"));

		lines.Add("\tdotnet publish -c Release -o /publish");

		return dockerfile + "\n" + string.Join("\n", lines);
	}

	private static IReadOnlyList<string> _CollectRequiredSurfaceVariables() {
		var source = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText("apps", "api", "Lib", "AppEnvironment.cs");

		// Matches _GetRequiredString(nameof(X)) / _GetRequiredString("LITERAL") and the
		// _GetRequiredInt pair — the fail-fast readers whose variables every process
		// that boots the app must supply. The helper DEFINITIONS do not match (their
		// argument is a parameter, not nameof/a literal), so only real read sites do.
		var matches = AppEnvironmentBuildEnvCompletenessSpec._RequiredReaderRegex().Matches(source);

		var names = new List<string>();
		foreach (Match match in matches) {
			var name = match.Groups[1].Success
				? match.Groups[1].Value
				: match.Groups[2].Value;
			if (!names.Contains(name)) {
				names.Add(name);
			}
		}

		foreach (var extra in AppEnvironmentBuildEnvCompletenessSpec._AdditionalSurfacesVariables) {
			if (!names.Contains(extra)) {
				names.Add(extra);
			}
		}

		return names;
	}

	public static TheoryData<string> RequiredSurfaceVariables() {
		var data = new TheoryData<string>();
		foreach (var name in AppEnvironmentBuildEnvCompletenessSpec._CollectRequiredSurfaceVariables()) {
			data.Add(name);
		}

		return data;
	}

	[Fact]
	public void ItShouldExtractTheKnownRequiredSetFailClosed() {
		// Pins the extractor: if AppEnvironment's reader calls are ever renamed or
		// reshaped past the regex above, this fails FIRST and the surface checks below
		// never pass vacuously.
		var names = AppEnvironmentBuildEnvCompletenessSpec._CollectRequiredSurfaceVariables();

		names.Should().Contain("POSTGRES_CONNECTION_STRING");
		names.Should().Contain("RESEND_API_KEY");
		names.Should().Contain("STAFF_OWNER_EMAIL");
		names.Should().Contain("SESSION_TOKEN_HEADER_KEY");
		names.Should().Contain("INVITATION_TOKEN_LENGTH");
		names.Should().Contain("SOCIAL_ACCOUNTS_MASTER_KEY");
		names.Should().Contain("TRUSTED_PROXY_CIDRS");
		names.Count.Should().BeGreaterThanOrEqualTo(12);
	}

	[Theory]
	[MemberData(nameof(AppEnvironmentBuildEnvCompletenessSpec.RequiredSurfaceVariables))]
	public void ItShouldProvideEveryRequiredVariableInEveryDockerfileProductionBlock(
		string variableName
	) {
		var dockerfile = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText("apps", "api", "Dockerfile");

		// The migrations stage (dotnet ef migrations bundle) boots the app under
		// Production with APP_ROLE=api. Since #2575 the env block is declared once in the
		// sources stage and the migrations stage inherits it through compiled. Pin that
		// inheritance, so a migrations stage rebased onto another image cannot lose the
		// block silently, and keep asserting per block: any FUTURE Production block must
		// carry the full required set too (a file-wide occurrence count would pass even
		// when it does not). Publish/doc-gen stops before AppEnvironment.Initialize.
		AppEnvironmentBuildEnvCompletenessSpec.SplitProductionBlocks(dockerfile).Count.Should().BeGreaterThanOrEqualTo(1,
			"because the sources stage declares the Production env the migrations stage boots "
				+ "with; no block means the env moved and this guard must be re-taught");
		dockerfile.Should().Contain("FROM sources AS compiled",
			"because the compiled stage must inherit the Production env of the sources stage");
		dockerfile.Should().Contain("FROM compiled AS migrations",
			"because the migrations bundle boots the app under Production and gets its env "
				+ "only by inheriting the sources stage through compiled");

		AppEnvironmentBuildEnvCompletenessSpec.CollectMissingVariablesPerProductionBlock(dockerfile, [variableName])
			.Should().BeEmpty(
				"because every ASPNETCORE_ENVIRONMENT=Production block that boots the app "
					+ "needs {0}; a block missing it fails `dotnet ef migrations bundle` with "
					+ "\"Environment variable '{0}' is not set\"",
				variableName);
	}

	[Fact]
	public void ItShouldGoRedOnAScratchThirdProductionBlockWithoutTheMasterKey() {
		// Paired proof for #1294: take the REAL Dockerfile and append a scratch EXTRA
		// ASPNETCORE_ENVIRONMENT=Production block carrying every required variable EXCEPT
		// SOCIAL_ACCOUNTS_MASTER_KEY (generated from the extractor so it cannot drift).
		// Under the retired file-wide “appears at least twice” rule this defect passed
		// silently; the per-block guard must flag exactly that block and variable.
		var real = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText("apps", "api", "Dockerfile");

		var scratched = AppEnvironmentBuildEnvCompletenessSpec._AppendScratchThirdProductionBlockOmitting(real,
			"SOCIAL_ACCOUNTS_MASTER_KEY");
		var violations = AppEnvironmentBuildEnvCompletenessSpec.CollectMissingVariablesPerProductionBlock(
			scratched,
			AppEnvironmentBuildEnvCompletenessSpec._CollectRequiredSurfaceVariables()
		);

		violations.Should().BeEquivalentTo(
			[$"block {AppEnvironmentBuildEnvCompletenessSpec.SplitProductionBlocks(real).Count + 1} is missing SOCIAL_ACCOUNTS_MASTER_KEY"],
			"a Production block without the master key must turn the guard red — "
				+ "and ONLY that omission, proving the other blocks stay satisfied"
		);

		// Sanity: the same checker on the UNMODIFIED Dockerfile stays green, so the red
		// above is attributable to the scratch block alone.
		AppEnvironmentBuildEnvCompletenessSpec.CollectMissingVariablesPerProductionBlock(
			real,
			AppEnvironmentBuildEnvCompletenessSpec._CollectRequiredSurfaceVariables()
		).Should().BeEmpty();
	}

	[Theory]
	[MemberData(nameof(AppEnvironmentBuildEnvCompletenessSpec.RequiredSurfaceVariables))]
	public void ItShouldProvideEveryRequiredVariableInTheE2eStackRuntimeEnvironment(
		string variableName
	) {
		var compose = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText("apps", "front", "docker-compose.test.yml");

		compose.Should().Contain(
			variableName,
			"because the front-e2e stack's api/migrate containers boot the app for "
			+ "real; a build-only fix crash-loops them at startup without it ({0})",
			variableName
		);
	}

	[Theory]
	[MemberData(nameof(AppEnvironmentBuildEnvCompletenessSpec.RequiredSurfaceVariables))]
	public void ItShouldDocumentEveryRequiredVariableInTheDeployRunbook(
		string variableName
	) {
		var runbook = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText(
			"docs", "deployment", "first-deploy-runbook.md"
		);

		runbook.Should().Contain(
			variableName,
			"because the operator REQUIRED table is where a missing {0} is diagnosed "
			+ "from a crash-looping deployment",
			variableName
		);
	}

	[Fact]
	public void ItShouldKeepTheDockerfilePlaceholderObviouslyNonSecret() {
		var dockerfile = AppEnvironmentBuildEnvCompletenessSpec._FindRepoFileText("apps", "api", "Dockerfile");

		// The build-time value must satisfy _ParseMasterKey (base64, exactly 32 bytes)
		// while being recognizably NOT a real key: the all-zero 32-byte key is the
		// repo's documented build placeholder (apps/api/Dockerfile,
		// packages/scripts-ts/src/verify-local.ts and the test fixtures). Pinning the
		// exact constant keeps the build surfaces aligned with the rest of the tooling
		// and prevents a genuine secret from being pasted into a committed file. It
		// protects nothing: the only consumer is the throwaway build-time migrations
		// bundle, and the placeholder is never used for real crypto.
		dockerfile.Should().Contain(
			AppEnvironmentBuildEnvCompletenessSpec._PlaceholderMasterKey,
			"because the committed all-zero build placeholder is deliberately "
				+ "non-secret and shared by apps/api/Dockerfile, "
				+ "packages/scripts-ts/src/verify-local.ts and the test fixtures"
		);
	}
}
