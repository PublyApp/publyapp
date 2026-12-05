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
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkSuspendStaffUsers> logger,
		CancellationToken cancellationToken = default
	) {
		return BulkActionRunner.RunAsync(
			body.UserIds,
			new BulkActionOptions<BulkStaffUserActionResult, BulkStaffUserActionResult>(
				Operation: userService.BulkSuspendStaffUsersAsync,
				CompletedLogTemplate:
					"Bulk suspend staff users completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (_, requestedUserIds) => requestedUserIds,
				WriteAuditAsync: BulkActionAudits.Single<BulkStaffUserActionResult>(
					AuditActions.StaffUserBulkSuspended,
					(result, requestedUserIds, _) => new {
						RequestedCount = requestedUserIds.Count,
						SucceededCount = result.SucceededCount,
						FailedCount = result.FailedCount,
						UserIds = requestedUserIds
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
