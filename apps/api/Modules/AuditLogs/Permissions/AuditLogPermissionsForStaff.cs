using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.AuditLogs.Permissions;

public class AuditLogPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "audit_logs";

	public Permission LIST { get; }
	public Permission GET { get; }
	public Permission EXPORT { get; }

	public AuditLogPermissionsForStaff() {
		this.LIST = Permission.DeclareStaff(
			this.KeyPrefix,
			"list",
			en: ("List audit logs", "View list of all audit logs"),
			fr: ("Lister les journaux d'audit", "Voir la liste de tous les journaux d'audit")
		);

		this.GET = Permission.DeclareStaff(
			this.KeyPrefix,
			"get",
			en: ("Get audit log", "View details of an audit log entry"),
			fr: ("Voir un journal d'audit", "Voir les details d'une entree du journal d'audit")
		);

		this.EXPORT = Permission.DeclareStaff(
			this.KeyPrefix,
			"export",
			en: ("Export audit logs", "Export audit logs as CSV or JSON"),
			fr: ("Exporter les journaux d'audit", "Exporter les journaux d'audit en CSV ou JSON")
		);
	}
}
