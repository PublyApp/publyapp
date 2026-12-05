using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class BulkDeleteStaffUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkDeleteStaffUsersBodyValidator
	: BulkGuidIdsValidator<BulkDeleteStaffUsersBody> {
	public BulkDeleteStaffUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}

public sealed class BulkDeleteStaffUsers {
	public static Task<Ok<BulkStaffUserActionResult>> Handle(
		[FromBody] BulkDeleteStaffUsersBody body,
		[FromServices] IStaffUserLifecycleService userService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkDeleteStaffUsers> logger,
		CancellationToken cancellationToken = default
	) {
		return BulkActionRunner.RunAsync(
			body.UserIds,
			new BulkActionOptions<BulkStaffUserActionResult, BulkStaffUserActionResult>(
				Operation: userService.BulkDeleteStaffUsersAsync,
				CompletedLogTemplate:
					"Bulk delete staff users completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (result, requestedUserIds) => requestedUserIds
					.Where(id => !result.FailedItems.Any(f => f.UserId == id))
					.ToList(),
				WriteAuditAsync: BulkActionAudits.Single<BulkStaffUserActionResult>(
					AuditActions.StaffUserBulkDeleted,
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
