using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Roles.Permissions;

public class RolePermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "roles";

	// ==== FOR STAFF ====
	public Permission LIST_FOR_STAFF { get; }
	public Permission LIST_USERS_FOR_STAFF_ROLE { get; }
	public Permission GET_FOR_STAFF { get; }
	public Permission CREATE_FOR_STAFF { get; }
	public Permission UPDATE_FOR_STAFF { get; }
	public Permission DELETE_FOR_STAFF { get; }

	// ==== FOR TENANT ====
	public Permission LIST_FOR_TENANT { get; }
	public Permission LIST_USERS_FOR_TENANT_ROLE { get; }
	public Permission GET_FOR_TENANT { get; }
	public Permission CREATE_FOR_TENANT { get; }
	public Permission UPDATE_FOR_TENANT { get; }
	public Permission DELETE_FOR_TENANT { get; }

	public RolePermissionsForStaff() {
		// ==== FOR STAFF ====
		this.LIST_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_staff",
			en: ("List staff roles", "List all staff roles"),
			fr: ("Liste les profils du staff", "Liste tous les profils du staff")
		);

		this.LIST_USERS_FOR_STAFF_ROLE = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_users_for_staff_role",
			en: ("List users assigned to a staff role", "List users assigned to a staff role"),
			fr: (
				"Lister les utilisateurs affectés à un profil du staff",
				"Lister les utilisateurs affectés à un profil du staff"
			)
		);

		this.GET_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_for_staff",
			en: ("View a staff role", "View a staff role"),
			fr: ("Voir un profil du staff", "Voir un profil du staff")
		);

		this.CREATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"create_for_staff",
			en: ("Create a staff role", "Create a new staff role"),
			fr: ("Créer un profil du staff", "Créer un nouveau profil du staff")
		);

		this.UPDATE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_for_staff",
			en: ("Update a staff role", "Update a staff role"),
			fr: ("Mise à jour d'un profil du staff", "Mettre à jour un profil de staff")
		);

		this.DELETE_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete_for_staff",
			en: ("Delete a staff role", "Delete a staff role"),
			fr: ("Supprimer un profil de staff", "Supprimer un profil de staff")
		);

		// ==== FOR TENANT ====
		this.LIST_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_tenant",
			en: ("List organization roles", "List all organization roles"),
			fr: ("Liste les profils de l'organisation", "Liste tous les profils de l'organisation")
		);

		this.LIST_USERS_FOR_TENANT_ROLE = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_users_for_tenant_role",
			en: (
				"List users assigned to an organization role",
				"List users assigned to an organization role"
			),
			fr: (
				"Lister les utilisateurs affectés à un profil de l'organisation",
				"Lister les utilisateurs affectés à un profil de l'organisation"
			)
		);

		this.GET_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"get_for_tenant",
			en: ("View an organization role", "View a single organization role"),
			fr: ("Voir un profil d'une organisation", "Voir un seul profil d'une organisation")
		);

		this.CREATE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"create_for_tenant",
			en: ("Create an organization role", "Create a new organization role"),
			fr: ("Créer un profil d'une organisation", "Créer un nouveau profil d'une organisation")
		);

		this.UPDATE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"update_for_tenant",
			en: ("Update an organization role", "Update an organization role"),
			fr: (
				"Mise à jour d'un profil d'une organisation",
				"Mettre à jour un profil d'une organisation"
			)
		);

		this.DELETE_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete_for_tenant",
			en: ("Delete an organization role", "Delete an organization role"),
			fr: ("Supprimer un profil d'une organisation", "Supprimer un profil d'une organisation")
		);
	}
}
