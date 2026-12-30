using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Handlers;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class BulkAssignStaffRoleUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkAssignStaffRoleUsersBodyValidator
	: BulkNamedGuidIdsValidator<BulkAssignStaffRoleUsersBody> {
	public BulkAssignStaffRoleUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}

public sealed class BulkAssignStaffRoleUsers {
	public static async Task<
		Results<
			Ok<BulkStaffRoleUserAssignActionResult>,
			AppBadRequestHttpResult,
			AppNotFoundHttpResult,
			AppForbiddenHttpResult,
			AppValidationProblemHttpResult
		>
	> Handle(
		[FromRoute] string roleId,
		[FromBody] BulkAssignStaffRoleUsersBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		[FromServices] IStaffRoleUserAssignmentAsStaffService staffRoleUserAssignmentAsStaffService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<BulkAssignStaffRoleUsers> logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest("Invalid roleId", ResponseKeys.MalformedId);
		}

		var actor = authContext.GetRequiredStaffAccount();

		if (!body.UserIds.TryGetGuidArray(out var parsedUserIds, out var invalidUserIds)) {
			return BulkStaffRoleUserIds.Malformed(invalidUserIds);
		}

		// A route permission alone must not let a non-full-access actor hand out the
		// full-access role (self-grant of every permission).
		if (!await roleAssignmentGuard.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(actor.UserId),
			[roleIdGuid],
			cancellationToken
		)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can assign the full-access role",
				ResponseKeys.FullAccessRoleAssignmentRefused
			);
		}

		if (!await roleAssignmentGuard.HoldsRolePermissionsAsync(new StaffRoleGrantArgs(actor.UserId, [roleIdGuid], parsedUserIds), cancellationToken)) {
			return TenantInvitationRefusalProblems.CannotGrantUnheldPermissions();
		}

		// Collapse duplicates up front so the bulk action stays idempotent.
		var requestedUserIds = parsedUserIds.Distinct().ToList();

		var result = await staffRoleUserAssignmentAsStaffService.AssignStaffRoleUsersAsync(
			new AssignStaffRoleUsersArgs(RoleId: roleIdGuid, UserIds: requestedUserIds),
			cancellationToken
		);

		if (result is AssignStaffRoleUsersServiceResult.RoleNotFound) {
			return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
		}

		if (result is not AssignStaffRoleUsersServiceResult.Success success) {
			throw new InvalidOperationException(
				"Unhandled AssignStaffRoleUsersServiceResult type: "
				+ result.GetType().Name
			);
		}

		// One audit row per member who actually gained the role; skipped ids are
		// already reported in the response and must not pollute the audit trail.
		await BulkActionAudits.WriteManyBestEffortAsync(
			auditLogService,
			actor.UserId,
			RoleAuditActions.Staff.Role.User.Assigned,
			success.AssignedUserIds,
			_ => new { roleId = roleIdGuid },
			(log, exception, _, succeededCount) => log.LogError(
				exception,
				"Failed to write audit logs for bulk staff role user assign; "
					+ "{Count} entries lost.",
				succeededCount
			),
			logger
		);

		return TypedResults.Ok(success.Result);
	}
}
