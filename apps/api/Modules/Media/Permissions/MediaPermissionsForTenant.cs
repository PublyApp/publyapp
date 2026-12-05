using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Media.Permissions;

public class MediaPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "media";

	public Permission VIEW { get; }
	public Permission UPLOAD { get; }
	public Permission EDIT { get; }
	public Permission DELETE { get; }

	public MediaPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View media library", "Browse the media library"),
			fr: ("Voir la médiathèque", "Parcourir la médiathèque")
		);

		this.UPLOAD = Permission.DeclareTenant(
			this.KeyPrefix,
			"upload",
			en: ("Upload media", "Upload files to the media library"),
			fr: ("Téléverser des médias", "Téléverser des fichiers dans la médiathèque")
		);

		this.EDIT = Permission.DeclareTenant(
			this.KeyPrefix,
			"edit",
			en: ("Edit media", "Edit media details and metadata"),
			fr: ("Modifier les médias", "Modifier les détails et les métadonnées des médias")
		);

		this.DELETE = Permission.DeclareTenant(
			this.KeyPrefix,
			"delete",
			en: ("Delete media", "Remove files from the media library"),
			fr: ("Supprimer des médias", "Supprimer des fichiers de la médiathèque")
		);
	}
}
