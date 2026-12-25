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
		// These keys are the canonical tenant-module gates consumed end to end:
		// seeding, staff tenant-role management, tenant auth data, and tenant UI gating.
		this.ACCESS_DASHBOARD = Permission.DeclareTenant(
			this.KeyPrefix,
			"access_dashboard",
			en: ("Access the dashboard", "Access the organization dashboard"),
			fr: ("Accéder au tableau de bord", "Accéder au tableau de bord de l'organisation")
		);

		this.ACCESS_BILLING = Permission.DeclareTenant(
			this.KeyPrefix,
			"access_billing",
			en: ("Access billing", "Access organization billing"),
			fr: ("Accéder à la facturation", "Accéder à la facturation de l'organisation")
		);

		this.ACCESS_SETTINGS = Permission.DeclareTenant(
			this.KeyPrefix,
			"access_settings",
			en: ("Access settings", "Access organization settings"),
			fr: ("Accéder aux paramètres", "Accéder aux paramètres de l'organisation")
		);

		this.ACCESS_USERS = Permission.DeclareTenant(
			this.KeyPrefix,
			"access_users",
			en: ("Access users", "Access organization users"),
			fr: ("Accéder aux utilisateurs", "Accéder aux utilisateurs de l'organisation")
		);
	}
}
