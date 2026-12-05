using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Analytics.Permissions;

public class AnalyticsPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "analytics";

	public Permission VIEW { get; }
	public Permission EXPORT { get; }

	public AnalyticsPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View analytics", "View performance analytics"),
			fr: ("Voir les statistiques", "Consulter les statistiques de performance")
		);

		this.EXPORT = Permission.DeclareTenant(
			this.KeyPrefix,
			"export",
			en: ("Export reports", "Export analytics reports"),
			fr: ("Exporter les rapports", "Exporter les rapports de statistiques")
		);
	}
}
