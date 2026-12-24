using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Tenants.Audit;

/// <summary>
/// Audit actions written by the Tenants module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class TenantAuditActions {
	public static class Tenant {
		public const string Created = "tenant.created";
		public const string Suspended = "tenant.suspended";
		public const string Reactivated = "tenant.reactivated";
		public const string Updated = "tenant.updated";
		public const string Deleted = "tenant.deleted";
		public const string Restored = "tenant.restored";

		public static class Bulk {
			public const string Suspended = "tenant.bulk.suspended";
			public const string Reactivated = "tenant.bulk.reactivated";
			public const string Deleted = "tenant.bulk.deleted";
			public const string Restored = "tenant.bulk.restored";
		}
	}
}
