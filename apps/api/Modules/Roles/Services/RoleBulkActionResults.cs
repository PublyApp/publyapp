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
	string ErrorKey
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
	public static readonly BulkReason NotFound = new(
		"Role not found",
		ResponseKeys.RoleNotFound.Value
	);
	private static readonly BulkReason _StaffFullAccess = new(
		"Full-access system roles cannot be deleted",
		ResponseKeys.FullAccessRoleUndeletable.Value
	);
	private static readonly BulkReason _StaffDefault = new(
		"Default roles cannot be deleted",
		ResponseKeys.StaffRoleDefaultDeleteNotAllowed.Value
	);
	private static readonly BulkReason _TenantFullAccess = new(
		"Full-access system role cannot be deleted",
		ResponseKeys.FullAccessRoleUndeletable.Value
	);
	private static readonly BulkReason _TenantDefault = new(
		"Default tenant role cannot be deleted",
		ResponseKeys.TenantRoleDefaultDeleteNotAllowed.Value
	);

	public static BulkRoleActionFailedItem Item(Guid roleId, BulkReason reason) {
		return new BulkRoleActionFailedItem(roleId, reason.Error, reason.Key);
	}

	public static BulkReason? ForStaff(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessReason: BulkRoleDeletionErrors._StaffFullAccess,
			defaultReason: BulkRoleDeletionErrors._StaffDefault
		);
	}

	public static BulkReason? ForTenant(Role role) {
		return BulkRoleDeletionErrors._Resolve(
			role,
			fullAccessReason: BulkRoleDeletionErrors._TenantFullAccess,
			defaultReason: BulkRoleDeletionErrors._TenantDefault
		);
	}

	private static BulkReason? _Resolve(
		Role role,
		BulkReason fullAccessReason,
		BulkReason defaultReason
	) {
		if (role.IsFullAccess) {
			return fullAccessReason;
		}

		return role.IsDefault ? defaultReason : null;
	}
}
