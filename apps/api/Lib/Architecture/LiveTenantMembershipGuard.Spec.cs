using FluentAssertions;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #2674 guard: a query that keeps only live tenant memberships uses the one shared
/// specification <see cref="UserAccount.IsLiveTenantMembership"/>, never a hand-written
/// <c>x.Scope == AccountScope.Tenant</c>. Syntactic scan of <c>Modules/</c> and <c>Lib/</c>
/// (not <c>Lib/Testing</c>, not specs, not the entity that defines the rule). Every
/// remaining comparison is allow-listed per file with a reason: the allow-list is exact
/// (file + count), so a new copy fails and an entry that no longer matches fails too.
/// Blind spot: a comparison through a pattern (<c>x.Scope is AccountScope.Tenant</c>).
/// </summary>
public sealed class LiveTenantMembershipGuardSpec {
	private sealed record Allowed(string File, int Count, string Reason);

	private const string _IncludesDeleted = "deliberately reads soft-deleted memberships too, so the live-only specification would change the result";

	private const string _NotALiveRule = "not the live tenant membership rule (tenant OR project scope, a scope switch, or an entity property check)";

	private static readonly Allowed[] _AllowList = [
		new("Modules/AuditLogs/Services/TenantActivityQueryService.cs", 1, LiveTenantMembershipGuardSpec._IncludesDeleted + " (audit history of a former member)"),
		new("Modules/Dashboard/Services/DashboardQueryService.cs", 2, LiveTenantMembershipGuardSpec._IncludesDeleted + " (counts accounts alive during the period)"),
		new("Modules/Impersonations/Services/ImpersonationService.cs", 1, LiveTenantMembershipGuardSpec._IncludesDeleted + " (unchanged here, tracked apart)"),
		new("Modules/Permissions/Services/PermissionService.cs", 1, LiveTenantMembershipGuardSpec._NotALiveRule + " (staff / tenant / project switch on a projection)"),
		new("Modules/Roles/Services/RoleService.cs", 1, "predicate sits on a navigation (uap.UserAccount), not on a UserAccount range variable"),
		new("Modules/Roles/Services/StaffRoleAsStaffService.cs", 1, LiveTenantMembershipGuardSpec._NotALiveRule),
		new("Modules/Users/Seeders/UserAccountSeeder.cs", 1, LiveTenantMembershipGuardSpec._IncludesDeleted + " (seeder reuses existing rows)"),
		new("Modules/Users/Services/AccountService.cs", 3, LiveTenantMembershipGuardSpec._NotALiveRule + " (identity conflict covers tenant and project accounts)"),
		new("Modules/Users/Services/CreateStaffUserService.cs", 1, LiveTenantMembershipGuardSpec._NotALiveRule),
		new("Modules/Users/Services/TenantUserCompanyMembershipService.cs", 2, LiveTenantMembershipGuardSpec._IncludesDeleted + " (restores a soft-deleted membership)"),
		new("Modules/Users/Services/TenantUserCompanyQueryService.cs", 2, LiveTenantMembershipGuardSpec._IncludesDeleted),
		new("Modules/Users/Services/TenantUserDetailsQueries.cs", 1, LiveTenantMembershipGuardSpec._IncludesDeleted),
		new("Modules/Users/Services/TenantUserIdentityService.cs", 2, LiveTenantMembershipGuardSpec._IncludesDeleted),
		new("Modules/Users/Services/TenantUserMembershipOperations.cs", 2, LiveTenantMembershipGuardSpec._IncludesDeleted + " (re-read after an update)"),
		new("Modules/Users/Services/TenantUserQueryService.cs", 1, LiveTenantMembershipGuardSpec._IncludesDeleted + " (cursor lookups)"),
		new("Lib/RequestAuthContext.cs", 1, LiveTenantMembershipGuardSpec._NotALiveRule),
	];

	private static readonly string[] _ScannedFolders = ["Modules", "Lib"];

	[Fact]
	public void ItShouldFindNoUnlistedHandWrittenTenantScopeComparison() {
		var apiRoot = ApiSourceRoot.Find();
		var counts = LiveTenantMembershipGuardSpec._ScannedFolders
			.SelectMany(folder => Directory.EnumerateFiles(Path.Combine(apiRoot, folder), "*.cs", SearchOption.AllDirectories))
			.Select(file => Path.GetRelativePath(apiRoot, file).Replace('\\', '/'))
			.Where(LiveTenantMembershipGuardSpec._IsScanned)
			.Select(file => (File: file, Count: LiveTenantMembershipGuardSpec._CountComparisons(File.ReadAllText(Path.Combine(apiRoot, file)))))
			.Where(entry => entry.Count > 0)
			.ToDictionary(entry => entry.File, entry => entry.Count);

		string.Join('\n', LiveTenantMembershipGuardSpec._Mismatches(counts, LiveTenantMembershipGuardSpec._AllowList))
			.Should().BeEmpty(
				"a query for live tenant memberships must use UserAccount.IsLiveTenantMembership (compose an extra Where for a variant); "
				+ "allow-list the file with a reason only if the query is not that rule"
			);
	}

	[Fact]
	public void ItShouldCountOnlyScopeComparisonsAgainstTheTenantScope() {
		const string source = """
			class C {
				void M() {
					var a = db.UserAccount.Where(ua => ua.Scope == AccountScope.Tenant);
					var b = db.UserAccount.Where(ua => AccountScope.Tenant == ua.Scope);
					var c = db.UserAccount.Where(ua => ua.Scope == AccountScope.Staff);
					var d = db.UserAccount.Where(UserAccount.IsLiveTenantMembership);
					var e = new UserAccount { Scope = AccountScope.Tenant };
				}
			}
			""";

		LiveTenantMembershipGuardSpec._CountComparisons(source).Should().Be(2);
	}

	[Fact]
	public void ItShouldFailWhenAnAllowedFileGainsACopyOrLosesOne() {
		var allowed = new[] { new Allowed("F.cs", 1, "reason") };

		LiveTenantMembershipGuardSpec._Mismatches(new Dictionary<string, int> { ["F.cs"] = 1 }, allowed).Should().BeEmpty();
		LiveTenantMembershipGuardSpec._Mismatches(new Dictionary<string, int> { ["F.cs"] = 2 }, allowed).Should().HaveCount(1);
		LiveTenantMembershipGuardSpec._Mismatches(new Dictionary<string, int>(), allowed).Should().HaveCount(1);
		LiveTenantMembershipGuardSpec._Mismatches(new Dictionary<string, int> { ["G.cs"] = 1 }, allowed).Should().HaveCount(2);
	}

	private static bool _IsScanned(string file) {
		return !file.EndsWith(".Spec.cs", StringComparison.Ordinal)
			&& !file.StartsWith("Lib/Testing/", StringComparison.Ordinal)
			&& file != "Modules/Users/Entities/UserAccount.cs";
	}

	private static List<string> _Mismatches(IReadOnlyDictionary<string, int> found, Allowed[] allowList) {
		var allowed = allowList.ToDictionary(entry => entry.File, entry => entry.Count);
		var problems = found
			.Where(entry => entry.Value != allowed.GetValueOrDefault(entry.Key))
			.Select(entry => $"{entry.Key}: {entry.Value} hand-written `Scope == AccountScope.Tenant`, allow-list says {allowed.GetValueOrDefault(entry.Key)}")
			.ToList();
		problems.AddRange(allowed.Keys
			.Where(file => !found.ContainsKey(file))
			.Select(file => $"{file}: allow-listed but no longer compares the tenant scope, remove the entry"));
		return problems;
	}

	private static int _CountComparisons(string source) {
		return CSharpSyntaxTree.ParseText(source).GetRoot()
			.DescendantNodes()
			.OfType<BinaryExpressionSyntax>()
			.Count(binary => binary.IsKind(SyntaxKind.EqualsExpression)
				&& ((LiveTenantMembershipGuardSpec._IsScope(binary.Left) && LiveTenantMembershipGuardSpec._IsTenantScope(binary.Right))
					|| (LiveTenantMembershipGuardSpec._IsTenantScope(binary.Left) && LiveTenantMembershipGuardSpec._IsScope(binary.Right))));
	}

	private static bool _IsScope(ExpressionSyntax side) {
		return side is MemberAccessExpressionSyntax { Name.Identifier.Text: "Scope" };
	}

	private static bool _IsTenantScope(ExpressionSyntax side) {
		return side is MemberAccessExpressionSyntax { Name.Identifier.Text: "Tenant", Expression: IdentifierNameSyntax { Identifier.Text: "AccountScope" } };
	}
}
