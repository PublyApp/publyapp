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
/// Tenant self-service reactivation of a suspended member. Gated by <c>members.suspend</c>:
/// the catalog has no separate reactivate key, and lifting a suspension is the other half of
/// the same decision. Same tenant-from-context and self-action rule as the suspend route.
/// </summary>
public sealed class ReactivateTenantUserForTenant {
	public static async Task<Results<
		Ok<Staff.ReactivateTenantUserResult>,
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

		var result = await tenantUserMembershipService.ReactivateTenantUserAsync(
			new TenantMemberActionArgs(
				tenantId,
				userIdGuid,
				RoleAssignmentActor.InTenant(actorUserId, tenantId)
			),
			cancellationToken
		);

		switch (result) {
			case UserServices.ReactivateTenantUserResult.Success success:
				await auditLogService.LogTenantUserReactivatedAsync(
					actorUserId,
					tenantId,
					success.UserData,
					cancellationToken
				);
				return TypedResults.Ok(success.UserData.ToReactivatedWire());
			case UserServices.ReactivateTenantUserResult.NotFound:
				return TenantMemberRefusalProblems.NotAMember();
			case UserServices.ReactivateTenantUserResult.NotSuspended:
				return TenantMemberRefusalProblems.NotSuspended();
			case UserServices.ReactivateTenantUserResult.ActorNotFullAccess:
				return TenantMemberRefusalProblems.CannotActOnOwner();
			default:
				throw new InvalidOperationException(
					$"Unknown reactivate tenant user result: {result.GetType().Name}"
				);
		}
	}
}
