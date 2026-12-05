using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.SocialAccounts.Permissions;

public class SocialAccountPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "socialaccounts";

	public Permission VIEW { get; }
	public Permission MANAGE { get; }
	public Permission PUBLISH { get; }

	public SocialAccountPermissionsForTenant() {
		this.VIEW = Permission.Declare(
			this.KeyPrefix,
			"view",
			en: ("View social accounts", "See connected accounts and their status"),
			fr: ("Voir les comptes sociaux", "Consulter les comptes connectés et leur statut")
		);

		this.MANAGE = Permission.Declare(
			this.KeyPrefix,
			"manage",
			en: ("Manage social accounts", "Connect, reconnect and disconnect publishing accounts"),
			fr: (
				"Gérer les comptes sociaux",
				"Connecter, reconnecter et déconnecter les comptes de publication"
			)
		);

		this.PUBLISH = Permission.Declare(
			this.KeyPrefix,
			"publish",
			en: ("Publish through social accounts", "Use connected accounts as publish targets for content"),
			fr: (
				"Publier via les comptes sociaux",
				"Utiliser les comptes connectés comme cibles de publication du contenu"
			)
		);
	}
}
