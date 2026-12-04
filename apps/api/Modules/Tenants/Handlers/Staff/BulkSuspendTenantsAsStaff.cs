using System.Text.Json;

using FluentValidation;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record BulkSuspendTenantsAsStaffBody {
	public JsonElement TenantIds { get; init; }
	public JsonElement? Reason { get; init; }
}

public class BulkSuspendTenantsAsStaffBodyValidator
	: BulkGuidIdsValidator<BulkSuspendTenantsAsStaffBody> {
	public BulkSuspendTenantsAsStaffBodyValidator()
		: base(
			x => x.TenantIds,
			"TenantIds",
			"tenant ID",
			cascadeMode: CascadeMode.Stop
		) {
		this.RuleFor(x => x.Reason)
			.MustBeNullableStringWithMaxLength("Reason", 500);
	}
}
