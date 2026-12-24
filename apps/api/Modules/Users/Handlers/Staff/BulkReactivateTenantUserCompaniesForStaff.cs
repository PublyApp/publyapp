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
/// Reactivates one or more suspended company memberships for a tenant user as a staff admin.
/// </summary>
public sealed class BulkReactivateTenantUserCompaniesForStaff {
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
		[FromServices] ILogger<BulkReactivateTenantUserCompaniesForStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyShared.RunAsync(
			userId,
			body,
			UserAuditActions.Tenant.User.Companies.Bulk.Reactivated,
			(id, ids, token) =>
				tenantUserCompanyMembershipService
					.BulkReactivateTenantUserCompaniesForStaffAsync(
						new(id, ids, RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId)),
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
