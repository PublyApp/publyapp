using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Users.Permissions;

public class MemberPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "members";

	public Permission VIEW { get; }
	public Permission MANAGE { get; }
	public Permission SUSPEND { get; }
	public Permission REMOVE { get; }

	public MemberPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: (
				"View members",
				"See member account identity, role, status, and organization access"
			),
			fr: (
				"Voir les membres",
				"Consulter l'identité, le rôle, le statut et les accès des comptes"
			)
		);

		this.MANAGE = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage",
			en: (
				"Manage members",
				"Change member account roles and statuses; role assignment requires roles.assign_members"
			),
			fr: (
				"Gérer les membres",
				"Modifier les rôles et statuts des comptes; l'affectation aux profils exige "
					+ "roles.assign_members"
			)
		);

		this.SUSPEND = Permission.DeclareTenant(
			this.KeyPrefix,
			"suspend",
			en: ("Suspend members", "Temporarily block a member account without removing it"),
			fr: (
				"Suspendre des membres",
				"Bloquer temporairement un compte sans le retirer de l'organisation"
			)
		);

		this.REMOVE = Permission.DeclareTenant(
			this.KeyPrefix,
			"remove",
			en: (
				"Remove members",
				"Remove a member account from the organization and end its access"
			),
			fr: (
				"Retirer des membres",
				"Retirer un compte de l'organisation et mettre fin à ses accès"
			)
		);
	}
}
