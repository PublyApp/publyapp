using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class ReactivateTenantUserIdentityForStaff {
	public static async Task<Results<
		Ok<TenantUserDetailsForStaffResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppConflictHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromServices] ITenantUserIdentityService tenantUserIdentityService,
		[FromServices] IStaffTargetGuard targetGuard,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid userId",
				ResponseKeys.MalformedId
			);
		}

		// Reactivation clears the global User suspension only. Tenant-level
		// memberships that were separately suspended remain suspended.
		// The whole account is suspended or restored, in every organisation: the owner rule of the
		// staff target guard (full access anywhere) applies.
		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		if (await targetGuard.IsRefusedAsync(actorUserId, userIdGuid, cancellationToken)) {
			return TypedProblems.Forbidden(StaffTargetGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var result = await tenantUserIdentityService.ReactivateTenantUserIdentityForStaffAsync(
			userIdGuid,
			cancellationToken
		);

		if (result is ReactivateTenantUserIdentityResult.NotFound) {
			return TypedProblems.NotFound(
				"Tenant user not found",
				ResponseKeys.NotFound
			);
		}

		if (result is ReactivateTenantUserIdentityResult.NotSuspended) {
			return TypedProblems.Conflict(
				"Tenant user is not globally suspended",
				ResponseKeys.UserNotSuspended
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (result is not ReactivateTenantUserIdentityResult.Success success) {
			throw new InvalidOperationException(
				"Unhandled ReactivateTenantUserIdentityResult type: "
				+ $"{result.GetType().Name}"
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: UserAuditActions.Tenant.User.Identity.Reactivated,
				TargetId: userIdGuid,
				Details: new {
					TenantUserId = userIdGuid,
					ReactivatedByUserId = account.UserId,
				}
			),
			cancellationToken
		);

		return TypedResults.Ok(
			TenantUserDetailsForStaffMapper.Map(success.UserData)
		);
	}
}
