using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Roles.Audit;

/// <summary>
/// Audit actions written by the Roles module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class RoleAuditActions {
	public static class Staff {
		public static class Role {
			public const string Created = "staff.role.created";
			public const string Updated = "staff.role.updated";
			public const string Deleted = "staff.role.deleted";

			public static class Permissions {
				public const string Assigned = "staff.role.permissions.assigned";
				public const string Unassigned = "staff.role.permissions.unassigned";
			}

			public static class Bulk {
				// Distinguish bulk delete of staff roles from single-role delete audit events.
				public const string Deleted = "staff.role.bulk.deleted";
			}

			public static class User {
				public const string Assigned = "staff.role.user.assigned";
				public const string Unassigned = "staff.role.user.unassigned";
			}
		}
	}

	public static class Tenant {
		public static class Role {
			public const string Created = "tenant.role.created";
			public const string Updated = "tenant.role.updated";
			public const string Deleted = "tenant.role.deleted";

			public static class Permissions {
				public const string Assigned = "tenant.role.permissions.assigned";
				public const string Unassigned = "tenant.role.permissions.unassigned";
			}

			public static class User {
				// Membership changes are the only history for user_account_roles rows, which are
				// hard-deleted on unassign. Keep assign and unassign as distinct actions so the audit
				// trail reconstructs a member's role timeline without inspecting row existence.
				public const string Assigned = "tenant.role.user.assigned";
				public const string Unassigned = "tenant.role.user.unassigned";
			}

			public static class Bulk {
				public const string Deleted = "tenant.role.bulk.deleted";
			}
		}
	}
}
