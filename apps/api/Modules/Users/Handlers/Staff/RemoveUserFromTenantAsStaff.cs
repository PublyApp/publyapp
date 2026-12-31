using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Handlers.Tenant;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class RemoveUserFromTenantAsStaff {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromRoute] string userId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantUserMembershipService tenantUserMembershipService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<RemoveUserFromTenantAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		// Validate tenantId
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenantId",
				ResponseKeys.MalformedId
			);
		}

		// Validate userId
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid userId",
				ResponseKeys.MalformedId
			);
		}

		var result = await tenantUserMembershipService.RemoveUserFromTenantAsync(
			new TenantMemberActionArgs(
				tenantIdGuid,
				userIdGuid,
				RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId)
			),
			cancellationToken
		);

		if (result is RemoveUserFromTenantResult.Success) {
			if (logger.IsEnabled(LogLevel.Information)) {
				logger.LogInformation(
					"User {UserId} removed from tenant {TenantId}",
					userIdGuid,
					tenantIdGuid
				);
			}

			var account = authContext.GetRequiredStaffAccount();

			await auditLogService.LogTenantUserRemovedAsync(
				account.UserId,
				tenantIdGuid,
				userIdGuid,
				cancellationToken
			);

			return TypedResults.Ok(
				ApiResponse.Create(
					"User removed successfully",
					ResponseKeys.UserRemovedSuccess
				)
			);
		}

		if (result is RemoveUserFromTenantResult.NotFound) {
			return TypedProblems.NotFound(
				"User not found in tenant",
				ResponseKeys.NotFound
			);
		}

		if (result is RemoveUserFromTenantResult.ActorNotFullAccess) {
			return TenantMemberRefusalProblems.CannotActOnOwner();
		}

		if (result is RemoveUserFromTenantResult.CannotRemoveLastAdmin) {
			return TypedProblems.BadRequest(
				"Cannot remove the last admin from the tenant",
				ResponseKeys.CannotRemoveLastAdmin
			);
		}

		return TypedProblems.BadRequest(
			"Failed to remove user",
			ResponseKeys.BadRequest
		);
	}
}
