using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Permissions.Permissions;

public class PermissionPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "permissions";

	public Permission LIST_FOR_STAFF { get; }
	public Permission LIST_FOR_TENANT { get; }

	public PermissionPermissionsForStaff() {
		this.LIST_FOR_STAFF = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_staff",
			en: ("List for staff", "List permissions for staff"),
			fr: ("Lister les permissions du staff", "Lister les permissions du staff")
		);

		this.LIST_FOR_TENANT = Permission.DeclareStaff(
			this.KeyPrefix,
			"list_for_tenant",
			en: ("List for an organization", "List permissions for an organization"),
			fr: (
				"Lister les permissions d'une organisation",
				"Lister les permissions d'une organisation"
			)
		);
	}
}
