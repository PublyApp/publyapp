using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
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
		Func<Guid, IReadOnlyCollection<Guid>, CancellationToken,
			Task<TenantUserCompanyBulkActionResult>> operation,
		ITenantUserCompanyQueryService companyQueryService,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TypedProblems.BadRequest("Invalid userId", ResponseKeys.MalformedId);
		}

		var tenantUserExists = await companyQueryService
			.TenantUserExistsForCompanyActionsForStaffAsync(
				userIdGuid,
				cancellationToken
			);
		if (!tenantUserExists) {
			return TypedProblems.NotFound("Tenant user not found", ResponseKeys.NotFound);
		}

		var tenantIds = body.TenantIds.ToGuidArray();
		var result = await operation(userIdGuid, tenantIds, cancellationToken);

		await TenantUserCompanyShared.LogBulkActionAsync(
			auditLogService, authContext, logger, auditAction, userIdGuid, tenantIds, result
		);

		await TenantUserCompanyShared._LogRevokedInvitationsAsync(
			auditLogService, authContext, result, cancellationToken
		);

		return TypedResults.Ok(result);
	}

	// Linking replaces the person's own open invitation: audited like a normal revoke.
	private static async Task _LogRevokedInvitationsAsync(
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		TenantUserCompanyBulkActionResult result,
		CancellationToken cancellationToken
	) {
		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		foreach (var invitationId in result.RevokedInvitationIds ?? []) {
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: actorUserId,
					Action: InvitationAuditActions.Invitation.Revoked,
					TargetId: invitationId
				),
				cancellationToken
			);
		}
	}

	public static Task LogBulkActionAsync(
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		string action,
		Guid tenantUserId,
		IReadOnlyCollection<Guid> tenantIds,
		TenantUserCompanyBulkActionResult result
	) {
		var account = authContext.GetRequiredStaffAccount();

		// Audit logs deduplicate requested tenant IDs to align counts with bulk-result accounting.
		var requestedTenantIds = tenantIds.Distinct().ToList();
		return BulkActionAudits.WriteBestEffortAsync(
			auditLogService,
			new CreateAuditLogArgs(
				account.UserId,
				action,
				tenantUserId,
				new {
					TenantUserId = tenantUserId,
					RequestedCount = requestedTenantIds.Count,
					SucceededCount = result.SucceededCount,
					FailedCount = result.FailedCount,
					RequestedTenantIds = requestedTenantIds,
					FailedItems = result.FailedItems,
					PerformedByUserId = account.UserId
				}
			),
			logger
		);
	}
}
