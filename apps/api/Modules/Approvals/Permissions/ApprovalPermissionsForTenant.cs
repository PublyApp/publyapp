using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Approvals.Permissions;

public class ApprovalPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "approvals";

	public Permission REQUEST { get; }
	public Permission REVIEW { get; }

	public ApprovalPermissionsForTenant() {
		this.REQUEST = Permission.DeclareTenant(
			this.KeyPrefix,
			"request",
			en: ("Request approval", "Submit draft posts to the approval workflow before publishing"),
			fr: (
				"Demander une approbation",
				"Soumettre des brouillons au circuit d'approbation avant diffusion"
			)
		);

		this.REVIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"review",
			en: ("Review & approve", "Approve or reject posts submitted to the approval workflow"),
			fr: (
				"Examiner et approuver",
				"Approuver ou rejeter les contenus soumis au circuit de validation"
			)
		);
	}
}
