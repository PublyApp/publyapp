using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Invitations.Permissions;

public class InvitationPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "invitations";

	public Permission LIST_FOR_STAFF { get; }
	public Permission LIST_FOR_TENANT { get; }
	public Permission GET_FOR_STAFF { get; }
	public Permission CREATE_FOR_STAFF { get; }
	public Permission REVOKE_FOR_STAFF { get; }
	public Permission REVOKE_FOR_TENANT { get; }
	public Permission GET_LINK_FOR_STAFF { get; }
	public Permission RESEND_FOR_STAFF { get; }

	public InvitationPermissionsForStaff() {
		this.LIST_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_staff",
			en: ("List invitations for staff", "List invitations for staff"),
			fr: ("Lister les invitations pour le staff", "Lister les invitations pour le staff")
		);

		this.LIST_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_tenant",
			en: (
				"List invitations for an organization",
				"List invitations for a specific organization"
			),
			fr: (
				"Lister les invitations pour l'organisation",
				"Lister les invitations pour une organisation spécifique"
			)
		);

		this.GET_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_for_staff",
			en: ("View an invitation for staff", "View details of a staff invitation"),
			fr: (
				"Voir une invitation pour le staff",
				"Voir les détails d'une invitation pour le staff"
			)
		);

		this.CREATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"create_for_staff",
			en: ("Create an invitation for staff", "Create an invitation for staff"),
			fr: ("Créer une invitation pour le staff", "Créer une invitation pour le staff")
		);

		this.REVOKE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"revoke_for_staff",
			en: ("Revoke an invitation for staff", "Revoke an invitation for staff"),
			fr: ("Révoquer une invitation pour le staff", "Révoquer une invitation pour le staff")
		);

		this.REVOKE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"revoke_for_tenant",
			en: (
				"Revoke an invitation for an organization",
				"Revoke an invitation for a specific organization"
			),
			fr: (
				"Révoquer une invitation pour l'organisation",
				"Révoquer une invitation pour une organisation spécifique"
			)
		);

		// Extra actions for managing pending invitations.
		this.GET_LINK_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_link_for_staff",
			en: ("Get invitation link for staff", "Get invitation link for staff"),
			fr: (
				"Récupérer le lien d'invitation pour le staff",
				"Récupérer le lien d'invitation pour le staff"
			)
		);

		this.RESEND_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"resend_for_staff",
			en: ("Resend invitation for staff", "Resend invitation for staff"),
			fr: ("Renvoyer une invitation pour le staff", "Renvoyer une invitation pour le staff")
		);
	}
}
