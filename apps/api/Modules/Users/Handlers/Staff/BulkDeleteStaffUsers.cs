using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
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
		return StaffUserBulkActionRunner.RunAsync(
			body.UserIds,
			new StaffUserBulkActionOptions(
				Operation: userService.BulkDeleteStaffUsersAsync,
				CompletedLogTemplate:
					"Bulk delete staff users completed: {Succeeded} succeeded, {Failed} failed",
				AuditAction: AuditActions.StaffUserBulkDeleted,
				SelectSucceededUserIds: BulkDeleteStaffUsers._SelectSucceededUserIds,
				BuildAuditDetails: BulkDeleteStaffUsers._BuildAuditDetails
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}

	private static IReadOnlyList<Guid> _SelectSucceededUserIds(
		BulkStaffUserActionResult result,
		IReadOnlyList<Guid> requestedUserIds
	) {
		var failedUserIds = result.FailedItems
			.Select(item => item.UserId)
			.ToHashSet();

		return requestedUserIds
			.Where(userId => !failedUserIds.Contains(userId))
			.ToList();
	}

	private static object _BuildAuditDetails(
		BulkStaffUserActionResult result,
		IReadOnlyList<Guid> requestedUserIds,
		IReadOnlyList<Guid> succeededUserIds
	) {
		return new {
			RequestedCount = requestedUserIds.Count,
			SucceededCount = result.SucceededCount,
			FailedCount = result.FailedCount,
			RequestedUserIds = requestedUserIds,
			SucceededUserIds = succeededUserIds,
			FailedItems = result.FailedItems
		};
	}
}
