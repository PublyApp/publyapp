using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Channels.Permissions;

public class ChannelPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "channels";

	public Permission VIEW { get; }
	public Permission CONNECT { get; }
	public Permission DISCONNECT { get; }
	public Permission MANAGE { get; }

	public ChannelPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View channels", "View connected publishing channels"),
			fr: ("Voir les canaux", "Consulter les canaux de publication connectés")
		);

		this.CONNECT = Permission.DeclareTenant(
			this.KeyPrefix,
			"connect",
			en: ("Connect channels", "Connect new publishing channels"),
			fr: ("Connecter des canaux", "Connecter de nouveaux canaux de publication")
		);

		this.DISCONNECT = Permission.DeclareTenant(
			this.KeyPrefix,
			"disconnect",
			en: ("Disconnect channels", "Disconnect publishing channels"),
			fr: ("Déconnecter des canaux", "Déconnecter des canaux de publication")
		);

		this.MANAGE = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage",
			en: ("Manage channels", "Manage channel settings and credentials"),
			fr: ("Gérer les canaux", "Gérer les paramètres et les identifiants des canaux")
		);
	}
}
