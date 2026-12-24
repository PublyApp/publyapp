using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// Suspends one or more company memberships for a tenant user as a staff admin.
/// </summary>
public sealed class BulkSuspendTenantUserCompaniesForStaff {
	public static Task<Results<
		Ok<TenantUserCompanyBulkActionResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromBody] TenantUserCompanyIdsForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService tenantUserCompanyMembershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkSuspendTenantUserCompaniesForStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyShared.RunAsync(
			userId,
			body,
			UserAuditActions.Tenant.User.Companies.Bulk.Suspended,
			(id, ids, token) =>
				tenantUserCompanyMembershipService
					.BulkSuspendTenantUserCompaniesForStaffAsync(new(id, ids, RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId)), token),
			companyQueryService,
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
