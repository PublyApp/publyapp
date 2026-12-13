using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Settings.Permissions;

public class SettingsPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "settings";

	public Permission VIEW { get; }
	public Permission EDIT { get; }

	public SettingsPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View settings", "View workspace settings"),
			fr: ("Voir les paramètres", "Consulter les paramètres de l'espace de travail")
		);

		this.EDIT = Permission.DeclareTenant(
			this.KeyPrefix,
			"edit",
			en: ("Edit settings", "Edit workspace settings"),
			fr: ("Modifier les paramètres", "Modifier les paramètres de l'espace de travail")
		);
	}
}
