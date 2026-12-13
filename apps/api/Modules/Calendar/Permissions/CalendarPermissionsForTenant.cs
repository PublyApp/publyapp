using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Calendar.Permissions;

public class CalendarPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "calendar";

	public Permission VIEW { get; }
	public Permission MANAGE { get; }

	public CalendarPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View calendar", "View the content calendar"),
			fr: ("Voir le calendrier", "Consulter le calendrier de contenu")
		);

		this.MANAGE = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage",
			en: ("Manage calendar", "Reschedule and organize the content calendar"),
			fr: ("Gérer le calendrier", "Réorganiser les contenus et modifier leurs dates de diffusion")
		);
	}
}
