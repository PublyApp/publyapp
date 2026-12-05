using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Tenants.Permissions;

public class TenantModulePermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "modules";

	public Permission ACCESS_DASHBOARD { get; }
	public Permission ACCESS_BILLING { get; }
	public Permission ACCESS_SETTINGS { get; }
	public Permission ACCESS_USERS { get; }

	public TenantModulePermissionsForTenant() {
		this.ACCESS_DASHBOARD = Permission.Declare(
			this.KeyPrefix,
			"access_dashboard",
			en: ("Access the dashboard", "Access the tenant dashboard"),
			fr: ("Accéder au tableau de bord", "Accéder au tableau de bord du tenant")
		);

		this.ACCESS_BILLING = Permission.Declare(
			this.KeyPrefix,
			"access_billing",
			en: ("Access billing", "Access tenant billing"),
			fr: ("Accéder à la facturation", "Accéder à la facturation du tenant")
		);

		this.ACCESS_SETTINGS = Permission.Declare(
			this.KeyPrefix,
			"access_settings",
			en: ("Access settings", "Access tenant settings"),
			fr: ("Accéder aux paramètres", "Accéder aux paramètres du tenant")
		);

		this.ACCESS_USERS = Permission.Declare(
			this.KeyPrefix,
			"access_users",
			en: ("Access users", "Access tenant users"),
			fr: ("Accéder aux utilisateurs", "Accéder aux utilisateurs du tenant")
		);
	}
}
