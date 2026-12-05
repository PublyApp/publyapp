using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.SocialAccounts.Permissions;

/// <summary>
/// Tenant-scoped permissions for the social-accounts slice (Epic C §1 decision 5):
/// three verbs assigned through roles like every other tenant permission.
/// Tenant admins hold them implicitly.
/// </summary>
public class SocialAccountPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "socialaccounts";

	public Permission VIEW { get; }
	public Permission MANAGE { get; }
	public Permission PUBLISH { get; }

	public SocialAccountPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View social accounts", "See connected accounts and their status"),
			fr: ("Voir les comptes sociaux", "Consulter les comptes connectés et leur statut")
		);

		this.MANAGE = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage",
			en: ("Manage social accounts", "Connect, reconnect and disconnect publishing accounts"),
			fr: (
				"Gérer les comptes sociaux",
				"Connecter, reconnecter et déconnecter les comptes de publication"
			)
		);

		this.PUBLISH = Permission.DeclareTenant(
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
