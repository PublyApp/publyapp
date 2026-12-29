using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class BulkAssignTenantRoleUsersAsStaffBody {
	[Required]
	public JsonElement UserAccountIds { get; init; }
}

public sealed class BulkAssignTenantRoleUsersAsStaffBodyValidator
	: AbstractValidator<BulkAssignTenantRoleUsersAsStaffBody> {
	// Same ceiling as assignment-resolution, so a drawer can resolve then assign one page.
	private const int _MaxUserAccountIds = 200;

	public BulkAssignTenantRoleUsersAsStaffBodyValidator() {
		this.RuleFor(x => x.UserAccountIds).MustBeRequiredGuidArray(
			"userAccountIds",
			"userAccountId",
			BulkAssignTenantRoleUsersAsStaffBodyValidator._MaxUserAccountIds,
			nameInvalidItems: true
		);
	}
}

public record BulkTenantRoleUserAssignActionFailedItem(
	Guid UserAccountId,
	string Reason
);

public record BulkTenantRoleUserAssignActionResult(
	int SucceededCount,
	int FailedCount,
	List<BulkTenantRoleUserAssignActionFailedItem> FailedItems
);

/// <summary>
/// Bulk twin of <see cref="AssignTenantRoleUserAsStaff"/> (same permission pair, same
/// full-access guard, same per-member service call) with the partial-success answer of
/// <c>BulkAssignStaffRoleUsers</c>.
/// </summary>
public sealed class BulkAssignTenantRoleUsersAsStaff {
	public static async Task<
		Results<
			Ok<BulkTenantRoleUserAssignActionResult>,
			AppBadRequestHttpResult,
			AppNotFoundHttpResult,
			AppForbiddenHttpResult,
			AppValidationProblemHttpResult
		>
	> Handle(
		[FromRoute] string tenantId,
		[FromRoute] string roleId,
		[FromBody] BulkAssignTenantRoleUsersAsStaffBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		[FromServices] ITenantRoleAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest("Invalid tenant ID", ResponseKeys.MalformedId);
		}

		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest("Invalid roleId", ResponseKeys.MalformedId);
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

		// One single-assign call per member: one transaction, lock order, cap check and audit
		// entry each, so the single assign stays the only copy of those rules. Members are
		// processed one after the other, so two overlapping bulk requests never wait on each
		// other while holding a lock (no deadlock, whatever the order of their ids).
		// Duplicates are collapsed up front so the bulk action stays idempotent.
		var failedItems = new List<BulkTenantRoleUserAssignActionFailedItem>();
		var assignedCount = 0;
		var userAccountIds = body.UserAccountIds
			.ToValidatedGuidArray("userAccountIds", "userAccountId")
			.Distinct()
			.ToList();

		foreach (var userAccountId in userAccountIds) {
			var result = await tenantRoleService.SetTenantRoleUserAsync(
				new SetTenantRoleUserArgs(
					TenantId: tenantIdGuid,
					RoleId: roleIdGuid,
					UserAccountId: userAccountId,
					IsAssigned: true,
					ActorUserId: account.UserId
				),
				cancellationToken
			);

			// The role lock does not depend on the member: a missing role is missing for all.
			if (result is SetTenantRoleUserResult.RoleNotFound) {
				return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
			}

			// The service writes each audit entry in the transaction of its junction row.
			var reason = BulkAssignTenantRoleUsersAsStaff._FailureReason(result);
			if (reason is null) {
				assignedCount++;
			} else {
				failedItems.Add(new BulkTenantRoleUserAssignActionFailedItem(userAccountId, reason));
			}
		}

		return TypedResults.Ok(
			new BulkTenantRoleUserAssignActionResult(assignedCount, failedItems.Count, failedItems)
		);
	}

	// null = the member gained the role just now.
	private static string? _FailureReason(SetTenantRoleUserResult result) {
		return result switch {
			SetTenantRoleUserResult.Success { Changed: true } => null,
			SetTenantRoleUserResult.Success => BulkStaffRoleUserAssignActionFailureReasons.AlreadyAssigned,
			SetTenantRoleUserResult.MemberNotFound => BulkStaffRoleUserAssignActionFailureReasons.NotFound,
			SetTenantRoleUserResult.MaxRolesPerUserExceeded => BulkStaffRoleUserAssignActionFailureReasons.MaxRolesExceeded,
			_ => throw new InvalidOperationException(
				"Unhandled SetTenantRoleUserResult type: " + result.GetType().Name
			),
		};
	}
}
