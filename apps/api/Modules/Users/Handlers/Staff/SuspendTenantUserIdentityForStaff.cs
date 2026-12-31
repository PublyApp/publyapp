using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class SuspendTenantUserIdentityForStaff {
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

		// This is a global User status change, not a per-tenant membership
		// suspension. The service enforces last-admin protection across tenants.
		// The whole account is suspended or restored, in every organisation: the owner rule of the
		// staff target guard (full access anywhere) applies.
		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		if (await targetGuard.IsRefusedAsync(actorUserId, userIdGuid, cancellationToken)) {
			return TypedProblems.Forbidden(StaffTargetGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var result = await tenantUserIdentityService.SuspendTenantUserIdentityForStaffAsync(
			userIdGuid,
			cancellationToken
		);

		if (result is SuspendTenantUserIdentityResult.NotFound) {
			return TypedProblems.NotFound(
				"Tenant user not found",
				ResponseKeys.NotFound
			);
		}

		if (result is SuspendTenantUserIdentityResult.AlreadySuspended) {
			return TypedProblems.Conflict(
				"Tenant user is already globally suspended",
				ResponseKeys.UserAlreadySuspended
			);
		}

		if (result is SuspendTenantUserIdentityResult.CannotSuspendLastAdmin) {
			return TypedProblems.BadRequest(
				"Cannot suspend the last admin from the tenant",
				ResponseKeys.CannotSuspendLastAdmin
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (result is not SuspendTenantUserIdentityResult.Success success) {
			throw new InvalidOperationException(
				"Unhandled SuspendTenantUserIdentityResult type: "
				+ $"{result.GetType().Name}"
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: UserAuditActions.Tenant.User.Identity.Suspended,
				TargetId: userIdGuid,
				Details: new {
					TenantUserId = userIdGuid,
					SuspendedByUserId = account.UserId,
				}
			),
			cancellationToken
		);

		return TypedResults.Ok(
			TenantUserDetailsForStaffMapper.Map(success.UserData)
		);
	}
}
