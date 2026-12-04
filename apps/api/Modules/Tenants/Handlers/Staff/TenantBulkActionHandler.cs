using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class TenantBulkActionHandler {
	public static Task<Results<Ok<BulkTenantActionResult>, AppBadRequestHttpResult>>
	HandleSuspend(
		[FromBody] BulkSuspendTenantsAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<TenantBulkActionHandler> logger,
		CancellationToken cancellationToken = default
	) {
		var reason = body.Reason?.ValueKind == JsonValueKind.String
			? body.Reason.Value.GetString()
			: null;

		return TenantBulkActionHandler._HandleAsync(
			body.TenantIds, "Bulk suspend completed: {Succeeded} succeeded, {Failed} failed",
			AuditActions.TenantBulkSuspended, "tenant bulk suspend",
			tenantService.BulkSuspendAsync,
			result => new {
				Count = result.SucceededCount,
				FailedCount = result.FailedCount,
				Reason = reason,
			},
			auditLogService, authContext, logger, cancellationToken
		);
	}

	public static Task<Results<Ok<BulkTenantActionResult>, AppBadRequestHttpResult>>
	HandleReactivate(
		[FromBody] BulkReactivateTenantsAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<TenantBulkActionHandler> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantBulkActionHandler._HandleAsync(
			body.TenantIds, "Bulk reactivate completed: {Succeeded} succeeded, {Failed} failed",
			AuditActions.TenantBulkReactivated, "tenant bulk reactivate",
			tenantService.BulkReactivateAsync,
			result => new {
				Count = result.SucceededCount,
				FailedCount = result.FailedCount,
			},
			auditLogService, authContext, logger, cancellationToken
		);
	}

	public static Task<Results<Ok<BulkTenantActionResult>, AppBadRequestHttpResult>>
	HandleDelete(
		[FromBody] BulkDeleteTenantsAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<TenantBulkActionHandler> logger,
		CancellationToken cancellationToken = default
	) {
		return TenantBulkActionHandler._HandleAsync(
			body.TenantIds, "Bulk delete completed: {Succeeded} succeeded, {Failed} failed",
			AuditActions.TenantBulkDeleted, "tenant bulk delete",
			tenantService.BulkDeleteAsync,
			result => new {
				Count = result.SucceededCount,
				FailedCount = result.FailedCount,
			},
			auditLogService, authContext, logger, cancellationToken
		);
	}

	private static async Task<
		Results<Ok<BulkTenantActionResult>, AppBadRequestHttpResult>
	> _HandleAsync(
		JsonElement tenantIdsElement,
		string logTemplate,
		string auditAction,
		string auditFailureSubject,
		Func<IReadOnlyList<Guid>, CancellationToken, Task<BulkTenantActionResult>>
			operation,
		Func<BulkTenantActionResult, object> auditDetails,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		var requestedIds = tenantIdsElement.ToGuidArray().Distinct().ToList();
		var result = await operation(requestedIds, cancellationToken);

		if (logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				logTemplate,
				result.SucceededCount,
				result.FailedCount
			);
		}

		var account = authContext.AccountStaff;
		if (account is not null && result.SucceededIds.Count > 0) {
			try {
				await auditLogService.LogManyAsync(
					result.SucceededIds.Select(tenantId =>
						new CreateAuditLogArgs(
							UserId: account.UserId,
							Action: auditAction,
							TargetId: tenantId,
							Details: auditDetails(result)
						)
					).ToList(),
					cancellationToken
				);
			} catch (Exception ex) {
				logger.LogWarning(
					ex,
					"Failed to write audit logs for {BulkAction} by staff user {UserId}",
					auditFailureSubject,
					account.UserId
				);
			}
		}

		return TypedResults.Ok(result);
	}
}
