using System.Text.Json;

using FluentValidation;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record BulkReactivateTenantsAsStaffBody {
	public JsonElement TenantIds { get; init; }
}

public class BulkReactivateTenantsAsStaffBodyValidator
	: BulkGuidIdsValidator<BulkReactivateTenantsAsStaffBody> {
	public BulkReactivateTenantsAsStaffBodyValidator()
		: base(
			x => x.TenantIds,
			"TenantIds",
			"tenant ID",
			cascadeMode: CascadeMode.Stop
		) {
	}
}
