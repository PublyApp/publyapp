using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// Tenant self-service removal of another member. Same tenant-from-context and self-action rule
/// as the suspend route; the last full-access holder cannot be removed.
/// </summary>
public sealed class RemoveTenantUserForTenant {
	public static async Task<Results<
		NoContent,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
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

		var result = await tenantUserMembershipService.RemoveUserFromTenantAsync(
			tenantId,
			userIdGuid,
			cancellationToken
		);

		switch (result) {
			case RemoveUserFromTenantResult.Success:
				await auditLogService.LogTenantUserRemovedAsync(
					actorUserId,
					tenantId,
					userIdGuid,
					cancellationToken
				);
				return TypedResults.NoContent();
			case RemoveUserFromTenantResult.NotFound:
				return TenantMemberRefusalProblems.NotAMember();
			case RemoveUserFromTenantResult.CannotRemoveLastAdmin:
				return TenantMemberRefusalProblems.LastAdmin(
					ResponseKeys.CannotRemoveLastAdmin,
					"Cannot remove the last admin from the tenant"
				);
			default:
				throw new InvalidOperationException(
					$"Unknown remove tenant user result: {result.GetType().Name}"
				);
		}
	}
}
