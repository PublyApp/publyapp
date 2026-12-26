using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Handlers.Tenant;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class DeleteStaffUser {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppConflictHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromServices] IStaffUserLifecycleService userService,
		[FromServices] IStaffTargetGuard targetGuard,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid user ID",
				ResponseKeys.MalformedId
			);
		}

		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		if (actorUserId == userIdGuid) {
			return TenantMemberRefusalProblems.CannotActOnYourself();
		}

		if (await targetGuard.IsRefusedAsync(actorUserId, userIdGuid, cancellationToken)) {
			return TypedProblems.Forbidden(StaffTargetGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var result = await userService.DeleteStaffUserAsync(
			userIdGuid,
			cancellationToken
		);

		if (result is DeleteStaffUserResult.NotFound) {
			return TypedProblems.NotFound(
				"Staff user not found",
				ResponseKeys.UserNotFound
			);
		}

		if (result is DeleteStaffUserResult.CannotRemoveLastAdmin) {
			return TypedProblems.BadRequest(
				"Cannot delete the last Staff Owner",
				ResponseKeys.CannotDeleteLastStaffOwner
			);
		}

		if (result is DeleteStaffUserResult.NotSuspended) {
			return TypedProblems.BadRequest(
				"Only suspended staff users can be deleted",
				ResponseKeys.StaffUserNotSuspendedCannotDelete
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (result is not DeleteStaffUserResult.Success success) {
			throw new InvalidOperationException(
				$"Unknown delete staff user result: {result.GetType().Name}"
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: UserAuditActions.Staff.User.Deleted,
				TargetId: userIdGuid,
				Details: new { UserEmail = success.UserData.User.Email }
			),
			cancellationToken
		);

		return TypedResults.Ok(
			ApiResponse.Create(
				"Staff member deleted successfully",
				ResponseKeys.StaffUserDeletedSuccess
			)
		);
	}
}
