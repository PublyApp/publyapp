using FluentAssertions;

using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// A staff handler that suspends, reactivates or removes a member of an organisation (or the whole
/// person) names the acting staff member: either through <c>RoleAssignmentActor.Staff</c>, which
/// the membership operations judge inside their lock, or through <c>IStaffTargetGuard</c>.
/// Syntactic scan of the handlers. Add a writer to the list when a new service method acts on a member.
/// </summary>
public sealed class StaffMemberActionGuardCoverageSpec {
	private static readonly string[] _MemberWriters = [
		"RemoveUserFromTenantAsync",
		"BulkRemoveUsersFromTenantAsync",
		"SuspendTenantUserAsync",
		"ReactivateTenantUserAsync",
		"BulkRemoveTenantUserCompaniesForStaffAsync",
		"BulkSuspendTenantUserCompaniesForStaffAsync",
		"BulkReactivateTenantUserCompaniesForStaffAsync",
		"SuspendTenantUserIdentityForStaffAsync",
		"ReactivateTenantUserIdentityForStaffAsync",
	];

	private static Dictionary<string, string> _StaffHandlers() {
		var root = ApiSourceRoot.Find();
		return Directory.EnumerateFiles(Path.Combine(root, "Modules"), "*.cs", SearchOption.AllDirectories)
			.Where(file => file.Replace('\\', '/').Contains("/Handlers/Staff/", StringComparison.Ordinal)
				&& !file.EndsWith(".Spec.cs", StringComparison.Ordinal))
			.ToDictionary(file => Path.GetRelativePath(root, file).Replace('\\', '/'), File.ReadAllText);
	}

	[Fact]
	public void ItShouldNameTheActingStaffMemberInEveryHandlerThatActsOnAMember() {
		var unguarded = StaffMemberActionGuardCoverageSpec._StaffHandlers()
			.Where(handler => StaffMemberActionGuardCoverageSpec._MemberWriters
				.Any(writer => handler.Value.Contains(writer + "(", StringComparison.Ordinal))
				&& !handler.Value.Contains("IStaffTargetGuard", StringComparison.Ordinal)
				&& !handler.Value.Contains("RoleAssignmentActor.Staff(", StringComparison.Ordinal))
			.Select(handler => handler.Key);

		string.Join('\n', unguarded).Should().BeEmpty(
			"acting on a member must ask IStaffTargetGuard or pass RoleAssignmentActor.Staff"
		);
	}

	[Fact]
	public void ItShouldStillFindEachMemberWriterInAHandler() {
		var handlers = StaffMemberActionGuardCoverageSpec._StaffHandlers().Values.ToList();

		var stale = StaffMemberActionGuardCoverageSpec._MemberWriters
			.Where(writer => !handlers.Any(source => source.Contains(writer + "(", StringComparison.Ordinal)));

		string.Join('\n', stale).Should().BeEmpty("a renamed writer would silently leave the scan empty");
	}
}
