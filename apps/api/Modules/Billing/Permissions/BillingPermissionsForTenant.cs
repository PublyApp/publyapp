using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Billing.Permissions;

public class BillingPermissionsForTenant : ISlicePermissions {
	public string KeyPrefix { get; } = "billing";

	public Permission VIEW { get; }
	public Permission MANAGE { get; }

	public BillingPermissionsForTenant() {
		this.VIEW = Permission.DeclareTenant(
			this.KeyPrefix,
			"view",
			en: ("View billing", "View billing and invoices"),
			fr: ("Voir la facturation", "Consulter la facturation et les factures")
		);

		this.MANAGE = Permission.DeclareTenant(
			this.KeyPrefix,
			"manage",
			en: ("Manage billing", "Manage the subscription and payment methods"),
			fr: ("Gérer la facturation", "Gérer l'abonnement et les moyens de paiement")
		);
	}
}
