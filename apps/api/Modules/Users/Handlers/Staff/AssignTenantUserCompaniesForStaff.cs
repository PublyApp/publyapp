using PublyApp.Api.Lib.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class AssignTenantUserCompaniesForStaffBody
	: TenantUserCompanyIdsForStaffBody {
}

public sealed class AssignTenantUserCompaniesForStaffBodyValidator
	: BulkGuidIdsValidator<AssignTenantUserCompaniesForStaffBody> {
	public AssignTenantUserCompaniesForStaffBodyValidator()
		: base(x => x.TenantIds, "tenantIds", "tenantId") {
	}
}
