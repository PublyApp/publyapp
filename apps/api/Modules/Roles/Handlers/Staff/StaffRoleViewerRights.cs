using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// Fills, for the whole page at once, what the screen needs to offer only what the viewer may do
/// with each staff role. Comfort: <see cref="IRoleAssignmentGuard"/> still judges every action.
/// </summary>
internal static class StaffRoleViewerRights {
	public static async Task FillAsync(
		IReadOnlyCollection<StaffRoleItem> roles,
		IRoleAssignmentGuard guard,
		Guid actorUserId,
		CancellationToken cancellationToken
	) {
		var givable = await guard.FindGivableStaffRoleIdsAsync(
			actorUserId, roles.Select(role => role.Id).ToList(), cancellationToken
		);
		foreach (var role in roles) {
			role.MayGive = givable.Contains(role.Id);
		}
	}
}
