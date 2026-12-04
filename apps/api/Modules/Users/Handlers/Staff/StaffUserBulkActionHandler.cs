using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class StaffUserBulkActionHandler {
	public static Task<Ok<BulkStaffUserActionResult>> HandleSuspend(
		[FromBody] BulkSuspendStaffUsersBody body,
		[FromServices] IStaffUserLifecycleService userService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<StaffUserBulkActionHandler> logger,
		CancellationToken cancellationToken = default
	) {
		return StaffUserBulkActionHandler._HandleAsync(
			body.UserIds, "Bulk suspend staff users completed: {Succeeded} succeeded, {Failed} failed",
			AuditActions.StaffUserBulkSuspended,
			userService.BulkSuspendStaffUsersAsync,
			auditLogService, authContext, logger, cancellationToken
		);
	}

	public static Task<Ok<BulkStaffUserActionResult>> HandleReactivate(
		[FromBody] BulkReactivateStaffUsersBody body,
		[FromServices] IStaffUserLifecycleService userService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<StaffUserBulkActionHandler> logger,
		CancellationToken cancellationToken = default
	) {
		return StaffUserBulkActionHandler._HandleAsync(
			body.UserIds, "Bulk reactivate staff users completed: {Succeeded} succeeded, {Failed} failed",
			AuditActions.StaffUserBulkReactivated,
			userService.BulkReactivateStaffUsersAsync,
			auditLogService, authContext, logger, cancellationToken
		);
	}

	private static async Task<Ok<BulkStaffUserActionResult>> _HandleAsync(
		JsonElement userIdsElement,
		string logTemplate,
		string auditAction,
		Func<IReadOnlyCollection<Guid>, CancellationToken, Task<BulkStaffUserActionResult>>
			operation,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		var account = authContext.GetRequiredStaffAccount();

		var userIds = userIdsElement.ToGuidArray();
		var result = await operation(userIds, cancellationToken);

		if (logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				logTemplate,
				result.SucceededCount,
				result.FailedCount
			);
		}

		var distinctUserIds = userIds.Distinct().ToList();
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: auditAction,
				TargetId: null,
				Details: new {
					RequestedCount = distinctUserIds.Count,
					SucceededCount = result.SucceededCount,
					FailedCount = result.FailedCount,
					UserIds = distinctUserIds
				}
			),
			cancellationToken
		);

		return TypedResults.Ok(result);
	}
}
