using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Roles.Permissions;

public class RolePermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "roles";

	public Permission VIEW { get; }
	public Permission CREATE { get; }
	public Permission EDIT { get; }
	public Permission DELETE { get; }
	public Permission ASSIGN_MEMBERS { get; }
	public Permission MANAGE_PERMISSIONS { get; }

	public RolePermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View roles", "View permission roles"),
			fr: ("Voir les profils", "Consulter les profils de permissions")
		);

		this.CREATE = Permission.DeclareTenant(
			this.KeyPrefix,
			"create",
			en: ("Create roles", "Create new permission roles"),
			fr: ("Créer des profils", "Créer de nouveaux profils de permissions")
		);

		this.EDIT = Permission.DeclareTenant(
			this.KeyPrefix,
			"edit",
			en: ("Edit roles", "Edit permission role details"),
			fr: ("Modifier les profils", "Modifier les détails des profils de permissions")
		);

		this.DELETE = Permission.DeclareTenant(
			this.KeyPrefix,
			"delete",
			en: ("Delete roles", "Delete permission roles"),
			fr: ("Supprimer des profils", "Supprimer des profils de permissions")
		);

		this.ASSIGN_MEMBERS = Permission.DeclareTenant(
			this.KeyPrefix,
			"assign_members",
			en: ("Assign members to roles", "Assign members to permission roles"),
			fr: ("Affecter des membres aux profils", "Affecter des membres aux profils de permissions")
		);

		this.MANAGE_PERMISSIONS = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage_permissions",
			en: ("Manage role permissions", "Change the permissions granted by a role"),
			fr: ("Gérer les permissions des profils", "Modifier les permissions accordées par un profil")
		);
	}
}
