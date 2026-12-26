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

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class UnassignStaffRoleUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class UnassignStaffRoleUsersBodyValidator
	: BulkNamedGuidIdsValidator<UnassignStaffRoleUsersBody> {
	public UnassignStaffRoleUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}

public sealed class UnassignStaffRoleUsers {
	public static async Task<
		Results<
			Ok<BulkStaffRoleUserUnassignActionResult>,
			AppBadRequestHttpResult,
			AppNotFoundHttpResult,
			AppValidationProblemHttpResult,
			AppForbiddenHttpResult
		>
	> Handle(
		[FromRoute] string roleId,
		[FromBody] UnassignStaffRoleUsersBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		[FromServices] IStaffRoleUserAssignmentAsStaffService staffRoleUserAssignmentAsStaffService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<UnassignStaffRoleUsers> logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest("Invalid roleId", ResponseKeys.MalformedId);
		}

		var account = authContext.GetRequiredStaffAccount();

		// Taking the full-access role away is as privileged as giving it: only a full-access
		// staff member may touch that role's membership.
		if (!await roleAssignmentGuard.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(account.UserId),
			[roleIdGuid],
			cancellationToken
		)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can change who holds the full-access role",
				ResponseKeys.FullAccessRoleAssignmentRefused
			);
		}

		// Collapse duplicates up front so bulk actions stay idempotent and the
		// service does not waste work on repeated user IDs from the UI selection
		// model.
		if (!body.UserIds.TryGetGuidArray(out var parsedUserIds, out var invalidUserIds)) {
			return BulkStaffRoleUserIds.Malformed(invalidUserIds);
		}

		var requestedUserIds = parsedUserIds.Distinct().ToList();

		var result = await staffRoleUserAssignmentAsStaffService.UnassignStaffRoleUsersAsync(
			new UnassignStaffRoleUsersArgs(RoleId: roleIdGuid, UserIds: requestedUserIds),
			cancellationToken
		);

		if (result is UnassignStaffRoleUsersServiceResult.RoleNotFound) {
			return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
		}

		if (result is not UnassignStaffRoleUsersServiceResult.Success success) {
			throw new InvalidOperationException(
				"Unhandled UnassignStaffRoleUsersServiceResult type: "
				+ result.GetType().Name
			);
		}

		// One audit row per successfully unassigned user; skipped ids are already
		// reported in the response and must not pollute the audit trail.
		await BulkActionAudits.WriteManyBestEffortAsync(
			auditLogService,
			account.UserId,
			RoleAuditActions.Staff.Role.User.Unassigned,
			BulkSucceededIds.ExceptFailed(
				requestedUserIds,
				success.Result.FailedItems,
				item => item.UserId
			),
			_ => new { roleId = roleIdGuid },
			(log, exception, _, succeededCount) => log.LogError(
				exception,
				"Failed to write audit logs for bulk staff role user unassign; "
					+ "{Count} entries lost.",
				succeededCount
			),
			logger
		);

		return TypedResults.Ok(success.Result);
	}
}
