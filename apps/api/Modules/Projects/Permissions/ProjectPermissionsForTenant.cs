using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Projects.Permissions;

public class ProjectPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "projects";

	public Permission VIEW { get; }

	public ProjectPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View projects", "List the workspace's projects"),
			fr: ("Voir les projets", "Lister les projets de l'espace")
		);
	}
}
