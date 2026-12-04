using System.Text.Json;

using FluentValidation;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record BulkDeleteTenantsAsStaffBody {
	public JsonElement TenantIds { get; init; }
}

public class BulkDeleteTenantsAsStaffBodyValidator
	: BulkGuidIdsValidator<BulkDeleteTenantsAsStaffBody> {
	public BulkDeleteTenantsAsStaffBodyValidator()
		: base(
			x => x.TenantIds,
			"TenantIds",
			"tenant ID",
			cascadeMode: CascadeMode.Stop
		) {
	}
}
