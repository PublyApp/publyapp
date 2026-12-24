using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Tenants.Permissions;

public class TenantPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "tenants";

	public Permission LIST { get; }
	public Permission GET { get; }
	public Permission CREATE { get; }
	public Permission UPDATE { get; }
	public Permission DELETE { get; }
	public Permission SUSPEND { get; }
	public Permission REACTIVATE { get; }
	public Permission RESTORE { get; }

	public TenantPermissionsForStaff() {
		this.LIST = Permission.DeclareStaff(
			this.KeyPrefix,
			"list",
			en: ("List organizations", "List all organizations"),
			fr: ("Liste les organisations", "Liste toutes les organisations")
		);

		this.GET = Permission.DeclareStaff(
			this.KeyPrefix,
			"get",
			en: ("View an organization", "View an organization"),
			fr: ("Voir une organisation", "Voir une organisation")
		);

		this.CREATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"create",
			en: ("Create an organization", "Create a new organization"),
			fr: ("Créer une organisation", "Créer une nouvelle organisation")
		);

		this.UPDATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"update",
			en: ("Update an organization", "Update an organization"),
			fr: ("Mettre à jour une organisation", "Mettre à jour une organisation")
		);

		this.DELETE = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete",
			en: ("Delete an organization", "Delete an organization"),
			fr: ("Supprimer une organisation", "Supprimer une organisation")
		);

		this.SUSPEND = Permission.DeclareStaff(
			this.KeyPrefix,
			"suspend",
			en: ("Suspend an organization", "Suspend an organization"),
			fr: ("Suspendre une organisation", "Suspendre une organisation")
		);

		this.REACTIVATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"reactivate",
			en: ("Reactivate an organization", "Reactivate an organization"),
			fr: ("Réactiver une organisation", "Réactiver une organisation")
		);

		// Own grant, deliberately not implied by DELETE (plan #365, D3).
		this.RESTORE = Permission.DeclareStaff(
			this.KeyPrefix,
			"restore",
			en: ("Restore an organization", "Restore a soft-deleted organization"),
			fr: ("Restaurer une organisation", "Restaurer une organisation supprimée")
		);
	}
}
