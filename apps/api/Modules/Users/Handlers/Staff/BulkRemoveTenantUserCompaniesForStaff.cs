using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public class TenantUserCompanyIdsForStaffBody {
	[Required]
	public JsonElement TenantIds { get; init; }
}

public sealed class TenantUserCompanyIdsForStaffBodyValidator
	: BulkGuidIdsValidator<TenantUserCompanyIdsForStaffBody> {
	public TenantUserCompanyIdsForStaffBodyValidator()
		: base(x => x.TenantIds, "tenantIds", "tenantId") {
	}
}
