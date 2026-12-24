using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class BulkSuspendStaffUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkSuspendStaffUsersBodyValidator
	: BulkGuidIdsValidator<BulkSuspendStaffUsersBody> {
	public BulkSuspendStaffUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}

public sealed class BulkSuspendStaffUsers {
	public static Task<Ok<BulkStaffUserActionResult>> Handle(
		[FromBody] BulkSuspendStaffUsersBody body,
		[FromServices] IStaffUserLifecycleService userService,
		[FromServices] IStaffTargetGuard targetGuard,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkSuspendStaffUsers> logger,
		CancellationToken cancellationToken = default
	) {
		return BulkActionRunner.RunAsync(
			body.UserIds,
			new BulkActionOptions<BulkStaffUserActionResult, BulkStaffUserActionResult>(
				Operation: (ids, token) => targetGuard.RunBulkAsync(
					new RunStaffBulkArgs(authContext.GetRequiredStaffAccount().UserId, ids),
					userService.BulkSuspendStaffUsersAsync,
					token
				),
				CompletedLogTemplate:
					"Bulk suspend staff users completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (result, requestedUserIds) => BulkSucceededIds.ExceptFailed(
					requestedUserIds, result.FailedItems, item => item.UserId),
				WriteAuditAsync: BulkActionAudits.Single<BulkStaffUserActionResult>(
					UserAuditActions.Staff.User.Bulk.Suspended,
					(result, requestedUserIds, succeededUserIds) => new {
						RequestedCount = requestedUserIds.Count,
						SucceededCount = result.SucceededCount,
						FailedCount = result.FailedCount,
						RequestedUserIds = requestedUserIds,
						SucceededUserIds = succeededUserIds,
						FailedItems = result.FailedItems
					}
				),
				BuildResponse: result => result
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
