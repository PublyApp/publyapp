using System.Text.Json;

using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

using CompanyBulkResult = Microsoft.AspNetCore.Http.HttpResults.Results<
	Microsoft.AspNetCore.Http.HttpResults.Ok<
		PublyApp.Api.Modules.Users.Services.TenantUserCompanyBulkActionResult
	>,
	PublyApp.Api.Lib.ProblemResults.AppBadRequestHttpResult,
	PublyApp.Api.Lib.ProblemResults.AppNotFoundHttpResult
>;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public static class TenantUserCompanyBulkHandler {
	public static Task<CompanyBulkResult> HandleAssign(
		[FromRoute] string userId,
		[FromBody] AssignTenantUserCompaniesForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService membershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyBulkHandler._HandleAsync(
			userId, body.TenantIds, companyQueryService, auditLogService,
			authContext, AuditActions.TenantUserCompaniesAssigned,
			(id, ids, token) => membershipService
				.AssignTenantUserCompaniesForStaffAsync(new(id, ids), token),
			cancellationToken
		);
	}

	public static Task<CompanyBulkResult> HandleRemove(
		[FromRoute] string userId,
		[FromBody] TenantUserCompanyIdsForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService membershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyBulkHandler._HandleAsync(
			userId, body.TenantIds, companyQueryService, auditLogService,
			authContext, AuditActions.TenantUserCompaniesBulkRemoved,
			(id, ids, token) => membershipService
				.BulkRemoveTenantUserCompaniesForStaffAsync(new(id, ids), token),
			cancellationToken
		);
	}

	public static Task<CompanyBulkResult> HandleSuspend(
		[FromRoute] string userId,
		[FromBody] TenantUserCompanyIdsForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService membershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyBulkHandler._HandleAsync(
			userId, body.TenantIds, companyQueryService, auditLogService,
			authContext, AuditActions.TenantUserCompaniesBulkSuspended,
			(id, ids, token) => membershipService
				.BulkSuspendTenantUserCompaniesForStaffAsync(new(id, ids), token),
			cancellationToken
		);
	}

	public static Task<CompanyBulkResult> HandleReactivate(
		[FromRoute] string userId,
		[FromBody] TenantUserCompanyIdsForStaffBody body,
		[FromServices] ITenantUserCompanyMembershipService membershipService,
		[FromServices] ITenantUserCompanyQueryService companyQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyBulkHandler._HandleAsync(
			userId, body.TenantIds, companyQueryService, auditLogService,
			authContext, AuditActions.TenantUserCompaniesBulkReactivated,
			(id, ids, token) => membershipService
				.BulkReactivateTenantUserCompaniesForStaffAsync(
					new(id, ids),
					token
				),
			cancellationToken
		);
	}

	private static async Task<CompanyBulkResult> _HandleAsync(
		string userId,
		JsonElement tenantIdsElement,
		ITenantUserCompanyQueryService companyQueryService,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		string auditAction,
		Func<Guid, IReadOnlyCollection<Guid>, CancellationToken, Task<
			TenantUserCompanyBulkActionResult
		>> operation,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid userId",
				ResponseKeys.MalformedId
			);
		}

		var tenantUserExists = await companyQueryService
			.TenantUserExistsForCompanyActionsForStaffAsync(
				userIdGuid,
				cancellationToken
			);
		if (!tenantUserExists) {
			return TypedProblems.NotFound(
				"Tenant user not found",
				ResponseKeys.NotFound
			);
		}

		var tenantIds = tenantIdsElement.ToGuidArray();
		var result = await operation(userIdGuid, tenantIds, cancellationToken);

		await TenantUserCompanyBulkHandler._LogBulkActionAsync(
			auditLogService, authContext, auditAction, userIdGuid, tenantIds, result,
			cancellationToken
		);

		return TypedResults.Ok(result);
	}

	private static async Task _LogBulkActionAsync(
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		string action,
		Guid tenantUserId,
		IReadOnlyCollection<Guid> tenantIds,
		TenantUserCompanyBulkActionResult result,
		CancellationToken cancellationToken
	) {
		var account = authContext.GetRequiredStaffAccount();

		var requestedTenantIds = tenantIds.Distinct().ToList();
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: action,
				TargetId: tenantUserId,
				Details: new {
					TenantUserId = tenantUserId,
					RequestedCount = requestedTenantIds.Count,
					SucceededCount = result.SucceededCount,
					FailedCount = result.FailedCount,
					RequestedTenantIds = requestedTenantIds,
					FailedItems = result.FailedItems,
					PerformedByUserId = account.UserId
				}
			),
			cancellationToken
		);
	}
}
