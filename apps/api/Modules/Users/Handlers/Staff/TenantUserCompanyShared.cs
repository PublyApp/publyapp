using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// Shared audit-log and guard helpers for all four bulk-action handlers in this
/// action family; internal because it is scoped here, not a domain service.
/// Extracted in #538 C when the original single-file action family split into four files.
/// </summary>
internal static class TenantUserCompanyShared {
	public static async Task<Results<
		Ok<TenantUserCompanyBulkActionResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> RunAsync(
		string userId,
		TenantUserCompanyIdsForStaffBody body,
		string auditAction,
		Func<Guid, IReadOnlyCollection<Guid>, CancellationToken, Task<
			TenantUserCompanyBulkActionResult
		>> operation,
		ITenantUserCompanyQueryService companyQueryService,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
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

		var tenantIds = body.TenantIds.ToGuidArray();
		var result = await operation(userIdGuid, tenantIds, cancellationToken);

		await TenantUserCompanyShared.LogBulkActionAsync(
			auditLogService, authContext, auditAction, userIdGuid, tenantIds, result,
			cancellationToken
		);

		return TypedResults.Ok(result);
	}

	public static async Task LogBulkActionAsync(
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		string action,
		Guid tenantUserId,
		IReadOnlyCollection<Guid> tenantIds,
		TenantUserCompanyBulkActionResult result,
		CancellationToken cancellationToken
	) {
		var account = authContext.GetRequiredStaffAccount();

		// Audit logs deduplicate requested tenant IDs to align counts with bulk-result accounting.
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
