using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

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

/// <summary>
/// Assigns one or more company memberships to a tenant user as a staff admin.
/// </summary>
public sealed class AssignTenantUserCompaniesForStaff {
	public static Task<Results<
		Ok<TenantUserCompanyBulkActionResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromBody] AssignTenantUserCompaniesForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService tenantUserCompanyMembershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<AssignTenantUserCompaniesForStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyShared.RunAsync(
			userId,
			body,
			UserAuditActions.Tenant.User.Companies.Assigned,
			(id, ids, token) =>
				tenantUserCompanyMembershipService.AssignTenantUserCompaniesForStaffAsync(
					new(id, ids),
					token
				),
			companyQueryService,
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
