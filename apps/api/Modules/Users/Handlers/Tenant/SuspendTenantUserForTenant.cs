using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

using UserServices = PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// Tenant self-service suspension of another member. The tenant id comes from the
/// membership-verified auth context, never from the route. The self-action rule lives here and
/// not in <see cref="ITenantUserMembershipService"/>: « the actor » exists only on this
/// route, the shared service is keyed by tenant and target, and staff (who are never members)
/// must keep their behaviour unchanged.
/// </summary>
public sealed class SuspendTenantUserForTenant {
	public static async Task<Results<
		Ok<Staff.SuspendTenantUserResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromServices] ITenantUserMembershipService tenantUserMembershipService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TenantMemberRefusalProblems.MalformedUserId();
		}

		var actorUserId = authContext.GetRequiredTenantAccount().UserId;
		if (actorUserId == userIdGuid) {
			return TenantMemberRefusalProblems.CannotActOnYourself();
		}

		var result = await tenantUserMembershipService.SuspendTenantUserAsync(
			new TenantMemberActionArgs(
				tenantId,
				userIdGuid,
				RoleAssignmentActor.InTenant(actorUserId, tenantId)
			),
			cancellationToken
		);

		switch (result) {
			case UserServices.SuspendTenantUserResult.Success success:
				await auditLogService.LogTenantUserSuspendedAsync(
					actorUserId,
					tenantId,
					success.UserData,
					cancellationToken
				);
				return TypedResults.Ok(success.UserData.ToSuspendedWire());
			case UserServices.SuspendTenantUserResult.NotFound:
				return TenantMemberRefusalProblems.NotAMember();
			case UserServices.SuspendTenantUserResult.AlreadySuspended:
				return TenantMemberRefusalProblems.AlreadySuspended();
			case UserServices.SuspendTenantUserResult.CannotSuspendLastAdmin:
				return TenantMemberRefusalProblems.LastAdminSuspend();
			case UserServices.SuspendTenantUserResult.ActorNotFullAccess:
				return TenantMemberRefusalProblems.CannotActOnOwner();
			default:
				throw new InvalidOperationException(
					$"Unknown suspend tenant user result: {result.GetType().Name}"
				);
		}
	}
}
