using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class AssignTenantRoleUserAsStaff {
	public static async Task<Results<
		NoContent,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppValidationProblemHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromRoute] string roleId,
		[FromRoute(Name = "user_account_id")] string userAccountId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantRoleAsStaffService tenantRoleService,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid roleId",
				ResponseKeys.MalformedId
			);
		}

		if (!Guid.TryParse(userAccountId, out var userAccountIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid user_account_id",
				ResponseKeys.MalformedId
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (!await roleAssignmentGuard.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(account.UserId),
			[roleIdGuid],
			cancellationToken
		)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can assign the full-access role",
				ResponseKeys.FullAccessRoleAssignmentRefused
			);
		}

		var result = await tenantRoleService.AssignTenantRoleUsersAsync(
			new AssignTenantRoleUsersArgs(
				TenantId: tenantIdGuid,
				RoleId: roleIdGuid,
				UserAccountIds: [userAccountIdGuid],
				ActorUserId: account.UserId
			),
			cancellationToken
		);

		if (result is AssignTenantRoleUsersResult.RoleNotFound) {
			return TypedProblems.NotFound(
				"Role not found",
				ResponseKeys.NotFound
			);
		}

		if (result is not AssignTenantRoleUsersResult.Success success) {
			throw new InvalidOperationException("Unhandled result type");
		}

		// No audit call here: the service records the assignment in the same transaction as the
		// junction row, so the state change and its only history commit together.
		// Already assigned is an idempotent success.
		var status = success.Outcomes.Single().Status;
		if (status is TenantRoleUserAssignStatus.Assigned or TenantRoleUserAssignStatus.AlreadyAssigned) {
			return TypedResults.NoContent();
		}

		if (status == TenantRoleUserAssignStatus.MemberNotFound) {
			return TypedProblems.NotFound(
				"Tenant member not found",
				ResponseKeys.NotFound
			);
		}

		if (status != TenantRoleUserAssignStatus.MaxRolesPerUserExceeded) {
			throw new InvalidOperationException("Unhandled assign status: " + status);
		}

		var errors = new Dictionary<string, string[]> {
			["user_account_id"] = [
				$"Cannot assign more than {AppEnvironment.Instance.MAX_ROLES_PER_USER} roles"
			]
		};

		return TypedProblems.ValidationProblem(
			"Max roles per user exceeded",
			ResponseKeys.MaxRolesPerUserExceeded,
			errors
		);
	}
}
