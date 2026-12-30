using FluentAssertions;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// A handler that gives or takes back a role through one of the role-membership writers below
/// asks <c>IRoleAssignmentGuard</c> first: removing a role follows the same rule as giving it.
/// Syntactic scan of the handlers (not specs). Add a writer to the list when a new service
/// method changes who holds a role.
/// </summary>
public sealed class RoleAssignmentGuardCoverageSpec {
	private static readonly string[] _MembershipWriters = [
		"SetTenantRoleUserAsync",
		"AssignTenantRoleUsersAsync",
		"AssignStaffRoleUsersAsync",
		"UnassignStaffRoleUsersAsync",
		"UpdateStaffUserRolesAsync",
	];

	private static Dictionary<string, string> _Handlers() {
		var root = ApiSourceRoot.Find();
		return Directory.EnumerateFiles(Path.Combine(root, "Modules"), "*.cs", SearchOption.AllDirectories)
			.Where(file => file.Replace('\\', '/').Contains("/Handlers/", StringComparison.Ordinal)
				&& !file.EndsWith(".Spec.cs", StringComparison.Ordinal))
			.ToDictionary(file => Path.GetRelativePath(root, file).Replace('\\', '/'), File.ReadAllText);
	}

	[Fact]
	public void ItShouldAskTheRoleAssignmentGuardInEveryHandlerThatChangesWhoHoldsARole() {
		var unguarded = RoleAssignmentGuardCoverageSpec._Handlers()
			.Where(handler => RoleAssignmentGuardCoverageSpec._MembershipWriters
				.Any(writer => handler.Value.Contains(writer + "(", StringComparison.Ordinal))
				&& !handler.Value.Contains("IRoleAssignmentGuard", StringComparison.Ordinal))
			.Select(handler => handler.Key);

		string.Join('\n', unguarded).Should().BeEmpty(
			"giving or taking back a role must ask IRoleAssignmentGuard.CanAssignRolesAsync first"
		);
	}

	[Fact]
	public void ItShouldStillFindEachMembershipWriterInAHandler() {
		var handlers = RoleAssignmentGuardCoverageSpec._Handlers().Values.ToList();

		var stale = RoleAssignmentGuardCoverageSpec._MembershipWriters
			.Where(writer => !handlers.Any(source => source.Contains(writer + "(", StringComparison.Ordinal)));

		string.Join('\n', stale).Should().BeEmpty("a renamed writer would silently leave the scan empty");
	}
}
