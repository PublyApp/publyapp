using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Modules.Roles.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

// Represents per-item failures for bulk operations where some rows can succeed and
// some fail independently.
public sealed record BulkRoleActionFailedItem(
	Guid RoleId,
	string Error
);

// Normalized aggregate result returned from bulk delete operations.
public sealed record BulkRoleActionResult(
	int SucceededCount,
	int FailedCount,
	List<BulkRoleActionFailedItem> FailedItems
) : IBulkActionResult;

// One precedence rule for both bulk-delete partitions: a full-access role is reported
// before a default one, and only the literal messages differ per scope. Keeping it
// here stops the staff and tenant surfaces drifting apart.
internal static class BulkRoleDeletionErrors {
	public static string? ForStaff(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessMessage: "Full-access system roles cannot be deleted",
			defaultMessage: "Default roles cannot be deleted"
		);
	}

	public static string? ForTenant(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessMessage: "Full-access system role cannot be deleted",
			defaultMessage: "Default tenant role cannot be deleted"
		);
	}

	private static string? _Resolve(
		Role role,
		string fullAccessMessage,
		string defaultMessage
	) {
		if (role.IsFullAccess) {
			return fullAccessMessage;
		}

		return role.IsDefault ? defaultMessage : null;
	}
}
