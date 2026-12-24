using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Invitations.Permissions;

public class InvitationPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "invitations";

	public Permission VIEW { get; }
	public Permission CREATE { get; }
	public Permission REVOKE { get; }
	public Permission RESEND { get; }

	public InvitationPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View invitations", "View pending invitations"),
			fr: ("Voir les invitations", "Consulter les invitations en attente")
		);

		this.CREATE = Permission.DeclareTenant(
			this.KeyPrefix,
			"create",
			en: (
				"Create invitations",
				"Send people a link to join the organization with assigned access"
			),
			fr: (
				"Créer des invitations",
				"Envoyer un lien pour rejoindre l'organisation avec les accès attribués"
			)
		);

		this.REVOKE = Permission.DeclareTenant(
			this.KeyPrefix,
			"revoke",
			en: (
				"Revoke invitations",
				"Invalidate a pending invitation so its link can no longer be used"
			),
			fr: (
				"Révoquer des invitations",
				"Invalider une invitation en attente pour rendre son lien inutilisable"
			)
		);

		this.RESEND = Permission.DeclareTenant(
			this.KeyPrefix,
			"resend",
			en: ("Resend invitations", "Send the email for an existing pending invitation again"),
			fr: (
				"Renvoyer les invitations",
				"Envoyer de nouveau le courriel d'une invitation en attente"
			)
		);
	}
}
