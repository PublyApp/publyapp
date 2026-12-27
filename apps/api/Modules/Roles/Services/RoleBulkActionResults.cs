using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

// Represents per-item failures for bulk operations where some rows can succeed and
// some fail independently.
// `Error` is the English sentence older clients print; `ErrorKey` is the response key
// the screen translates.
public sealed record BulkRoleActionFailedItem(
	Guid RoleId,
	string Error,
	string? ErrorKey = null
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
	public const string NotFound = "Role not found";
	private const string _StaffFullAccess = "Full-access system roles cannot be deleted";
	private const string _StaffDefault = "Default roles cannot be deleted";
	private const string _TenantFullAccess = "Full-access system role cannot be deleted";
	private const string _TenantDefault = "Default tenant role cannot be deleted";

	public static BulkRoleActionFailedItem Item(Guid roleId, string error) {
		return new BulkRoleActionFailedItem(roleId, error, BulkRoleDeletionErrors._KeyOf(error));
	}

	private static string? _KeyOf(string error) {
		return error switch {
			BulkRoleDeletionErrors.NotFound => ResponseKeys.RoleNotFound.Value,
			BulkRoleDeletionErrors._StaffFullAccess or BulkRoleDeletionErrors._TenantFullAccess => ResponseKeys.FullAccessRoleUndeletable.Value,
			BulkRoleDeletionErrors._StaffDefault => ResponseKeys.StaffRoleDefaultDeleteNotAllowed.Value,
			BulkRoleDeletionErrors._TenantDefault => ResponseKeys.TenantRoleDefaultDeleteNotAllowed.Value,
			_ => null,
		};
	}

	public static string? ForStaff(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessMessage: BulkRoleDeletionErrors._StaffFullAccess,
			defaultMessage: BulkRoleDeletionErrors._StaffDefault
		);
	}

	public static string? ForTenant(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessMessage: BulkRoleDeletionErrors._TenantFullAccess,
			defaultMessage: BulkRoleDeletionErrors._TenantDefault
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
