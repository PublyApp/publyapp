using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.SystemNotices.Permissions;

public class SystemNoticePermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "system_notices";

	public Permission LIST { get; }
	public Permission GET { get; }
	public Permission CREATE { get; }
	public Permission UPDATE { get; }
	public Permission DELETE { get; }

	public SystemNoticePermissionsForStaff() {
		this.LIST = Permission.DeclareStaff(
			this.KeyPrefix,
			"list",
			en: ("List system notices", "View list of all system notices"),
			fr: ("Lister les avis système", "Voir la liste de tous les avis système")
		);

		this.GET = Permission.DeclareStaff(
			this.KeyPrefix,
			"get",
			en: ("Get system notice", "View details of a system notice"),
			fr: ("Voir un avis système", "Voir les détails d'un avis système")
		);

		this.CREATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"create",
			en: ("Create system notice", "Create a new system notice"),
			fr: ("Créer un avis système", "Créer un nouvel avis système")
		);

		this.UPDATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"update",
			en: ("Update system notice", "Update an existing system notice"),
			fr: ("Mettre à jour un avis système", "Mettre à jour un avis système existant")
		);

		this.DELETE = Permission.DeclareStaff(
			this.KeyPrefix,
			"delete",
			en: ("Delete system notice", "Delete a system notice"),
			fr: ("Supprimer un avis système", "Supprimer un avis système")
		);
	}
}
