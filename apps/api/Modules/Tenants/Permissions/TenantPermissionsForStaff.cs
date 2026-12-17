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
			en: ("List tenants", "List all tenants"),
			fr: ("Liste les tenants", "Liste tous les tenants")
		);

		this.GET = Permission.DeclareStaff(
			this.KeyPrefix,
			"get",
			en: ("View a tenant", "View a tenant"),
			fr: ("Voir un tenant", "Voir un tenant")
		);

		this.CREATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"create",
			en: ("Create a tenant", "Create a new tenant"),
			fr: ("Créer un tenant", "Créer un nouveau tenant")
		);

		this.UPDATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"update",
			en: ("Update a tenant", "Update a tenant"),
			fr: ("Mettre à jour un tenant", "Mettre à jour un tenant")
		);

		this.DELETE = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete",
			en: ("Delete a tenant", "Delete a tenant"),
			fr: ("Supprimer un tenant", "Supprimer un tenant")
		);

		this.SUSPEND = Permission.DeclareStaff(
			this.KeyPrefix,
			"suspend",
			en: ("Suspend a tenant", "Suspend a tenant"),
			fr: ("Suspendre un tenant", "Suspendre un tenant")
		);

		this.REACTIVATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"reactivate",
			en: ("Reactivate a tenant", "Reactivate a tenant"),
			fr: ("Réactiver un tenant", "Réactiver un tenant")
		);

		// Own grant, deliberately not implied by DELETE (plan #365, D3).
		this.RESTORE = Permission.DeclareStaff(
			this.KeyPrefix,
			"restore",
			en: ("Restore a tenant", "Restore a soft-deleted tenant"),
			fr: ("Restaurer un tenant", "Restaurer un tenant supprimé")
		);
	}
}
