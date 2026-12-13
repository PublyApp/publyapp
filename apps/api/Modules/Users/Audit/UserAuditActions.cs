using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Users.Audit;

/// <summary>
/// Audit actions written by the Users module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class UserAuditActions {
	public static class Tenant {
		public static class User {
			public const string Removed = "tenant.user.removed";
			public const string Exported = "tenant.user.exported";
			public const string Updated = "tenant.user.updated";
			public const string Suspended = "tenant.user.suspended";
			public const string Reactivated = "tenant.user.reactivated";

			public static class Bulk {
				public const string Removed = "tenant.user.bulk.removed";
			}

			public static class Identity {
				public const string Suspended = "tenant.user.identity.suspended";
				public const string Reactivated = "tenant.user.identity.reactivated";
			}

			public static class Email {
				public const string Updated = "tenant.user.email.updated";
			}

			public static class Companies {
				public const string Assigned = "tenant.user.companies.assigned";

				public static class Bulk {
					public const string Removed = "tenant.user.companies.bulk.removed";
					public const string Suspended = "tenant.user.companies.bulk.suspended";
					public const string Reactivated = "tenant.user.companies.bulk.reactivated";
				}
			}
		}
	}

	public static class Staff {
		public static class User {
			// Staff-user lifecycle/identity operations (high impact, explicitly auditable).
			public const string Suspended = "staff.user.suspended";
			public const string Reactivated = "staff.user.reactivated";
			public const string Deleted = "staff.user.deleted";

			public static class Bulk {
				public const string Suspended = "staff.user.bulk.suspended";
				public const string Reactivated = "staff.user.bulk.reactivated";
				public const string Deleted = "staff.user.bulk.deleted";
			}

			public static class Email {
				public const string Updated = "staff.user.email.updated";
			}
		}
	}
}
