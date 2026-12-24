using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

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

/// <summary>
/// Removes one or more company memberships from a tenant user as a staff admin.
/// </summary>
public sealed class BulkRemoveTenantUserCompaniesForStaff {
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
		[FromServices] ILogger<BulkRemoveTenantUserCompaniesForStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyShared.RunAsync(
			userId,
			body,
			UserAuditActions.Tenant.User.Companies.Bulk.Removed,
			(id, ids, token) =>
				tenantUserCompanyMembershipService
					.BulkRemoveTenantUserCompaniesForStaffAsync(new(id, ids, RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId)), token),
			companyQueryService,
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
