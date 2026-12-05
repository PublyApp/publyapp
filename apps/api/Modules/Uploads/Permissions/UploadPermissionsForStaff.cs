using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Uploads.Permissions;

public class UploadPermissionsForStaff : ISlicePermissions {
	public string KeyPrefix { get; } = "uploads";

	public Permission CREATE { get; }

	public UploadPermissionsForStaff() {
		this.CREATE = Permission.DeclareStaff(
			this.KeyPrefix,
			"create",
			en: ("Upload file", "Upload an image file and receive a served URL"),
			fr: ("Téléverser un fichier", "Téléverser une image et obtenir une URL")
		);
	}
}
