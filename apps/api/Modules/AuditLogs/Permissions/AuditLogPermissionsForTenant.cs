using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.AuditLogs.Permissions;

public class AuditLogPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "audit_logs";

	public Permission VIEW { get; }

	public AuditLogPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View audit logs", "View the audit log history"),
			fr: ("Voir les journaux d'audit", "Consulter l'historique des journaux d'audit")
		);
	}
}
