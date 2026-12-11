using FluentAssertions;

using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// #2737 guard: "this account may act" is <see cref="UserAccount.IsUsable"/> and "this tenant may
/// be used" is <see cref="Tenant.IsUsable"/>, never a hand-written <c>x.Status != AccountStatus.Suspended</c>
/// or <c>!t.IsDeleted &amp;&amp; t.Status == TenantStatus.Active</c>. Syntactic scan of <c>Modules/</c>,
/// <c>Lib/</c>, <c>Infrastructure/</c>, <c>Data/</c> (not <c>Lib/Testing</c>, not specs, not the entities
/// that define the rules). The allow-list is exact (file + count + reason): a new copy fails and an
/// entry that no longer matches fails too. The account shape is <c>!= AccountStatus.Suspended</c> or
/// <c>== AccountStatus.Active</c> (the enum has two values), with any qualification of the enum name.
/// Blind spots: a comparison through a pattern (<c>x.Status is not AccountStatus.Suspended</c>), a
/// <c>using static</c> bare <c>Suspended</c>, a tenant shape split across two <c>where</c> clauses or
/// written as <c>Tenant.IsActive(t.Status)</c>, the raw SQL of <c>TenantAsStaffService._BulkSuspendTenantRowsAsync</c>,
/// and a justified copy swapped for a new one in the same file (the count stays equal).
/// </summary>
public sealed class UsableRuleGuardSpec {
	private sealed record Allowed(string File, int Count, string Reason);

	private const string _AccountOnly = "tests the account term alone (no user terms), so it is not the usable-account rule";

	private static readonly Allowed[] _AccountAllowList = [
		new("Modules/Permissions/Services/PermissionService.cs", 4, "left to #2689 (permission and full-access queries)"),
		new("Modules/Roles/Services/FullAccessRoleQueries.cs", 3, "left to #2689 (permission and full-access queries)"),
		new("Modules/Roles/Services/StaffRoleAsStaffService.cs", 2, UsableRuleGuardSpec._AccountOnly + " (tenant or project identity conflict, staff account reuse)"),
		new("Modules/Users/Services/TenantUserMembershipOperations.cs", 1, UsableRuleGuardSpec._AccountOnly + " (atomic suspend of one membership, a suspended user must stay suspendable)"),
		new("Modules/Users/Services/TenantUserQueryService.cs", 1, "effective tenant-user status filter (active / suspended / globally suspended), not the usable rule"),
	];

	private static readonly Allowed[] _TenantAllowList = [];

	private const int _MinimumScannedFiles = 500;

	private static readonly string[] _ScannedFolders = ["Modules", "Lib", "Infrastructure", "Data"];

	[Fact]
	public void ItShouldFindNoUnlistedHandWrittenUsableAccountComparison() {
		UsableRuleGuardSpec._Mismatches(UsableRuleGuardSpec._Scan(UsableRuleGuardSpec._CountAccountComparisons), UsableRuleGuardSpec._AccountAllowList)
			.Should().BeEmpty("use UserAccount.IsUsable (or WhereUsableTenantMembership); allow-list a file only if the query is not that rule");
	}

	[Fact]
	public void ItShouldScanTheSourceTree() {
		UsableRuleGuardSpec._ScannedFileCount().Should().BeGreaterThan(UsableRuleGuardSpec._MinimumScannedFiles, "an empty scan would pass vacuously");
	}

	[Fact]
	public void ItShouldFindNoUnlistedHandWrittenUsableTenantShape() {
		UsableRuleGuardSpec._Mismatches(UsableRuleGuardSpec._Scan(UsableRuleGuardSpec._CountTenantShapes), UsableRuleGuardSpec._TenantAllowList)
			.Should().BeEmpty("use Tenant.IsUsable; allow-list a file only if the query is not that rule");
	}

	[Fact]
	public void ItShouldCountTheSuspendedInequalityAndTheActiveEqualityOfTheAccountStatus() {
		const string source = """
			class C {
				void M() {
					var a = db.UserAccount.Where(ua => ua.Status != AccountStatus.Suspended);
					var b = db.UserAccount.Where(ua => AccountStatus.Suspended != ua.Status);
					var c = db.UserAccount.Where(ua => ua.Status == AccountStatus.Suspended);
					var d = db.UserAccount.Where(ua => ua.User.Status != UserStatus.Suspended);
					var e = db.UserAccount.Where(UserAccount.IsUsable);
					var f = db.UserAccount.Where(ua => ua.Status == AccountStatus.Active);
					var g = db.UserAccount.Where(ua => ua.Status != PublyApp.Api.Modules.Users.Entities.AccountStatus.Suspended);
					var h = db.UserAccount.Where(ua => ua.Status != AccountStatus.Active);
				}
			}
			""";

		UsableRuleGuardSpec._CountAccountComparisons(source).Should().Be(4);
	}

	[Fact]
	public void ItShouldCountOnlyTheDeletedAndActiveTenantConjunction() {
		const string source = """
			class C {
				void M() {
					var a = db.Tenant.Where(t => !t.IsDeleted && t.Status == TenantStatus.Active);
					var b = db.Tenant.Where(t => t.Status == TenantStatus.Active && !t.IsDeleted);
					var c = db.Tenant.Where(t => t.Status == TenantStatus.Active);
					var d = db.Tenant.Where(t => !t.IsDeleted);
					var e = db.Tenant.Where(Tenant.IsUsable);
				}
			}
			""";

		UsableRuleGuardSpec._CountTenantShapes(source).Should().Be(2);
	}

	[Fact]
	public void ItShouldFailWhenAnAllowedFileGainsACopyOrLosesOne() {
		var allowed = new[] { new Allowed("F.cs", 1, "reason") };

		UsableRuleGuardSpec._Mismatches(new Dictionary<string, int> { ["F.cs"] = 1 }, allowed).Should().BeEmpty();
		UsableRuleGuardSpec._Mismatches(new Dictionary<string, int> { ["F.cs"] = 2 }, allowed).Should().HaveCount(1);
		UsableRuleGuardSpec._Mismatches(new Dictionary<string, int>(), allowed).Should().HaveCount(1);
		UsableRuleGuardSpec._Mismatches(new Dictionary<string, int> { ["G.cs"] = 1 }, allowed).Should().HaveCount(2);
	}

	private static IEnumerable<string> _ScannedFiles() {
		var apiRoot = ApiSourceRoot.Find();
		return UsableRuleGuardSpec._ScannedFolders
			.SelectMany(folder => Directory.EnumerateFiles(Path.Combine(apiRoot, folder), "*.cs", SearchOption.AllDirectories))
			.Select(file => Path.GetRelativePath(apiRoot, file).Replace('\\', '/'))
			.Where(UsableRuleGuardSpec._IsScanned);
	}

	private static int _ScannedFileCount() {
		return UsableRuleGuardSpec._ScannedFiles().Count();
	}

	private static Dictionary<string, int> _Scan(Func<string, int> count) {
		var apiRoot = ApiSourceRoot.Find();
		return UsableRuleGuardSpec._ScannedFiles()
			.Select(file => (File: file, Count: count(File.ReadAllText(Path.Combine(apiRoot, file)))))
			.Where(entry => entry.Count > 0)
			.ToDictionary(entry => entry.File, entry => entry.Count);
	}

	private static bool _IsScanned(string file) {
		return !file.EndsWith(".Spec.cs", StringComparison.Ordinal)
			&& !file.StartsWith("Lib/Testing/", StringComparison.Ordinal)
			&& file != "Modules/Users/Entities/UserAccount.cs"
			&& file != "Modules/Tenants/Entities/Tenant.cs";
	}

	private static List<string> _Mismatches(IReadOnlyDictionary<string, int> found, Allowed[] allowList) {
		var allowed = allowList.ToDictionary(entry => entry.File, entry => entry.Count);
		var problems = found
			.Where(entry => entry.Value != allowed.GetValueOrDefault(entry.Key))
			.Select(entry => $"{entry.Key}: {entry.Value} hand-written usable-rule copies, allow-list says {allowed.GetValueOrDefault(entry.Key)}")
			.ToList();
		problems.AddRange(allowed.Keys
			.Where(file => !found.ContainsKey(file))
			.Select(file => $"{file}: allow-listed but no longer holds a copy, remove the entry"));
		return problems;
	}

	private static int _CountAccountComparisons(string source) {
		return UsableRuleGuardSpec._Nodes<BinaryExpressionSyntax>(source)
			.Count(binary => (binary.IsKind(SyntaxKind.NotEqualsExpression) && UsableRuleGuardSpec._IsStatusComparison(binary, "AccountStatus", "Suspended"))
				|| (binary.IsKind(SyntaxKind.EqualsExpression) && UsableRuleGuardSpec._IsStatusComparison(binary, "AccountStatus", "Active")));
	}

	private static bool _IsStatusComparison(BinaryExpressionSyntax binary, string enumType, string enumValue) {
		return UsableRuleGuardSpec._IsMember(binary.Left, binary.Right, enumType, enumValue)
			|| UsableRuleGuardSpec._IsMember(binary.Right, binary.Left, enumType, enumValue);
	}

	private static bool _IsMember(ExpressionSyntax statusSide, ExpressionSyntax enumSide, string enumType, string enumValue) {
		return statusSide is MemberAccessExpressionSyntax { Name.Identifier.Text: "Status" }
			&& enumSide is MemberAccessExpressionSyntax { Name.Identifier.Text: var value, Expression: var qualifier }
			&& value == enumValue
			&& (qualifier is IdentifierNameSyntax { Identifier.Text: var type } ? type == enumType : qualifier is MemberAccessExpressionSyntax { Name.Identifier.Text: var qualified } && qualified == enumType);
	}

	private static int _CountTenantShapes(string source) {
		return UsableRuleGuardSpec._Nodes<BinaryExpressionSyntax>(source)
			.Where(binary => binary.IsKind(SyntaxKind.LogicalAndExpression) && binary.Parent is not BinaryExpressionSyntax { RawKind: (int)SyntaxKind.LogicalAndExpression })
			.Count(chain => {
				var operands = UsableRuleGuardSpec._Flatten(chain).ToList();
				return operands.Any(UsableRuleGuardSpec._IsNotDeleted) && operands.Any(UsableRuleGuardSpec._IsActiveTenantStatus);
			});
	}

	private static IEnumerable<ExpressionSyntax> _Flatten(ExpressionSyntax expression) {
		if (expression is BinaryExpressionSyntax binary && binary.IsKind(SyntaxKind.LogicalAndExpression)) {
			return UsableRuleGuardSpec._Flatten(binary.Left).Concat(UsableRuleGuardSpec._Flatten(binary.Right));
		}
		return [expression is ParenthesizedExpressionSyntax paren ? paren.Expression : expression];
	}

	private static bool _IsNotDeleted(ExpressionSyntax operand) {
		return operand is PrefixUnaryExpressionSyntax { RawKind: (int)SyntaxKind.LogicalNotExpression, Operand: MemberAccessExpressionSyntax { Name.Identifier.Text: "IsDeleted" } };
	}

	private static bool _IsActiveTenantStatus(ExpressionSyntax operand) {
		return operand is BinaryExpressionSyntax binary
			&& binary.IsKind(SyntaxKind.EqualsExpression)
			&& (UsableRuleGuardSpec._IsStatusComparison(binary, "TenantStatus", "Active"));
	}

	private static IEnumerable<T> _Nodes<T>(string source) where T : SyntaxNode {
		return CSharpSyntaxTree.ParseText(source).GetRoot().DescendantNodes().OfType<T>();
	}
}
