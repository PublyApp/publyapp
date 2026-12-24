using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Users.Permissions;

public class UserPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "users";

	// ==== FOR STAFF ====
	public Permission LIST_FOR_STAFF { get; }
	public Permission GET_FOR_STAFF { get; }
	public Permission CREATE_FOR_STAFF { get; }
	public Permission UPDATE_FOR_STAFF { get; }
	public Permission UPDATE_EMAIL_FOR_STAFF { get; }
	public Permission SUSPEND_FOR_STAFF { get; }
	public Permission REACTIVATE_FOR_STAFF { get; }
	public Permission DELETE_FOR_STAFF { get; }
	public Permission GET_ROLES_FOR_STAFF { get; }
	public Permission UPDATE_ROLES_FOR_STAFF { get; }

	// ==== FOR TENANT ====
	public Permission LIST_FOR_TENANT { get; }
	public Permission GET_FOR_TENANT { get; }
	public Permission CREATE_FOR_TENANT { get; }
	public Permission UPDATE_FOR_TENANT { get; }
	public Permission DELETE_FOR_TENANT { get; }

	public UserPermissionsForStaff() {
		// ==== FOR STAFF ====
		this.LIST_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_staff",
			en: ("List for staff", "List users for staff"),
			fr: ("Lister les utilisateurs du staff", "Lister les utilisateurs du staff")
		);

		this.GET_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_for_staff",
			en: ("View a user for staff", "View a user for staff"),
			fr: ("Voir un utilisateur du staff", "Voir un utilisateur du staff")
		);

		this.CREATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"create_for_staff",
			en: ("Create a user for staff", "Create a new user for staff"),
			fr: ("Créer un utilisateur du staff", "Créer un nouvel utilisateur du staff")
		);

		this.UPDATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_for_staff",
			en: ("Update a user for staff", "Update a user for staff"),
			fr: ("Mettre à jour un utilisateur du staff", "Mettre à jour un utilisateur du staff")
		);

		// Keep email change separate from the general update permission. This operation is
		// security-sensitive and should be granted intentionally.
		this.UPDATE_EMAIL_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_email_for_staff",
			en: (
				"Update staff user email",
				"Update a staff user's email (high risk)"
			),
			fr: (
				"Mettre à jour l'email d'un utilisateur du staff",
				"Mettre à jour l'email d'un utilisateur du staff (risque élevé)"
			)
		);

		this.SUSPEND_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"suspend_for_staff",
			en: ("Suspend a staff user", "Suspend a staff user"),
			fr: ("Suspendre un utilisateur du staff", "Suspendre un utilisateur du staff")
		);

		this.REACTIVATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"reactivate_for_staff",
			en: ("Reactivate a staff user", "Reactivate a suspended staff user"),
			fr: ("Réactiver un utilisateur du staff", "Réactiver un utilisateur du staff suspendu")
		);

		this.DELETE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete_for_staff",
			en: ("Delete a user for staff", "Delete a user for staff"),
			fr: ("Supprimer un utilisateur du staff", "Supprimer un utilisateur du staff")
		);

		this.GET_ROLES_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_roles_for_staff",
			en: ("View staff user roles", "View roles assigned to a staff user"),
			fr: (
				"Voir les profils d'un utilisateur du staff",
				"Voir les profils assignés à un utilisateur du staff"
			)
		);

		this.UPDATE_ROLES_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_roles_for_staff",
			en: ("Update staff user roles", "Assign or remove roles for a staff user"),
			fr: (
				"Mettre à jour les profils d'un utilisateur du staff",
				"Assigner ou retirer des profils à un utilisateur du staff"
			)
		);

		// ==== FOR TENANT ====
		this.LIST_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_tenant",
			en: ("List for an organization", "List users for an organization"),
			fr: (
				"Lister les utilisateurs d'une organisation",
				"Lister les utilisateurs d'une organisation"
			)
		);

		this.GET_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_for_tenant",
			en: ("View a user for an organization", "View a user for an organization"),
			fr: ("Voir un utilisateur d'une organisation", "Voir un utilisateur d'une organisation")
		);

		this.CREATE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"create_for_tenant",
			en: ("Create a user for an organization", "Create a new user for an organization"),
			fr: (
				"Créer un utilisateur d'une organisation",
				"Créer un nouvel utilisateur d'une organisation"
			)
		);

		this.UPDATE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_for_tenant",
			en: ("Update a user for an organization", "Update a user for an organization"),
			fr: (
				"Mettre à jour un utilisateur d'une organisation",
				"Mettre à jour un utilisateur d'une organisation"
			)
		);

		this.DELETE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete_for_tenant",
			en: ("Delete a user for an organization", "Delete a user for an organization"),
			fr: (
				"Supprimer un utilisateur d'une organisation",
				"Supprimer un utilisateur d'une organisation"
			)
		);
	}
}
