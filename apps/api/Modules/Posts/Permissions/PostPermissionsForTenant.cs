using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Posts.Permissions;

public class PostPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "posts";

	public Permission VIEW { get; }
	public Permission CREATE { get; }
	public Permission EDIT { get; }
	public Permission PUBLISH { get; }
	public Permission SCHEDULE { get; }
	public Permission DELETE { get; }

	public PostPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View posts", "View posts and their content"),
			fr: ("Voir les publications", "Consulter les publications et leur contenu")
		);

		this.CREATE = Permission.DeclareTenant(
			this.KeyPrefix,
			"create",
			en: ("Create posts", "Draft new posts"),
			fr: ("Créer des publications", "Rédiger de nouvelles publications")
		);

		this.EDIT = Permission.DeclareTenant(
			this.KeyPrefix,
			"edit",
			en: ("Edit posts", "Edit the content of existing posts"),
			fr: ("Modifier les publications", "Modifier le contenu des publications existantes")
		);

		this.PUBLISH = Permission.DeclareTenant(
			this.KeyPrefix,
			"publish",
			en: ("Publish posts", "Send content immediately to its connected publishing channels"),
			fr: ("Publier du contenu", "Diffuser immédiatement le contenu sur les canaux connectés")
		);

		this.SCHEDULE = Permission.DeclareTenant(
			this.KeyPrefix,
			"schedule",
			en: ("Schedule posts", "Set content to publish on connected channels at a later date"),
			fr: ("Planifier la diffusion", "Planifier leur diffusion sur les canaux à une date ultérieure")
		);

		this.DELETE = Permission.DeclareTenant(
			this.KeyPrefix,
			"delete",
			en: ("Delete posts", "Move posts to the recycle bin so they remain recoverable"),
			fr: (
				"Supprimer les publications",
				"Placer les contenus dans la corbeille pour permettre leur restauration"
			)
		);
	}
}
