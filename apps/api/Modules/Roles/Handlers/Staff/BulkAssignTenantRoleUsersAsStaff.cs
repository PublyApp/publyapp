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

/// <summary>Wire values, identical to the staff-role bulk assign.</summary>
public static class BulkTenantRoleUserAssignFailureReasons {
	public const string AlreadyAssigned = "already_assigned";
	public const string NotFound = "not_found";
	public const string MaxRolesExceeded = "max_roles_exceeded";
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

		// One batched service call: one transaction, so an unexpected error saves nobody, while
		// per-member refusals stay partial. Duplicates are collapsed (and ordered) by the service.
		var result = await tenantRoleService.AssignTenantRoleUsersAsync(
			new AssignTenantRoleUsersArgs(
				TenantId: tenantIdGuid,
				RoleId: roleIdGuid,
				UserAccountIds: body.UserAccountIds
					.ToValidatedGuidArray("userAccountIds", "userAccountId"),
				ActorUserId: account.UserId
			),
			cancellationToken
		);

		if (result is AssignTenantRoleUsersResult.RoleNotFound) {
			return TypedProblems.NotFound("Role not found", ResponseKeys.NotFound);
		}

		if (result is not AssignTenantRoleUsersResult.Success success) {
			throw new InvalidOperationException(
				"Unhandled AssignTenantRoleUsersResult type: " + result.GetType().Name
			);
		}

		// The service wrote each audit entry in the transaction of its link.
		var failedItems = success.Outcomes
			.Where(outcome => outcome.Status != TenantRoleUserAssignStatus.Assigned)
			.Select(outcome => new BulkTenantRoleUserAssignActionFailedItem(
				outcome.UserAccountId,
				BulkAssignTenantRoleUsersAsStaff._FailureReason(outcome.Status)
			))
			.ToList();

		return TypedResults.Ok(new BulkTenantRoleUserAssignActionResult(
			success.Outcomes.Count - failedItems.Count,
			failedItems.Count,
			failedItems
		));
	}

	private static string _FailureReason(TenantRoleUserAssignStatus status) {
		return status switch {
			TenantRoleUserAssignStatus.AlreadyAssigned => BulkTenantRoleUserAssignFailureReasons.AlreadyAssigned,
			TenantRoleUserAssignStatus.MemberNotFound => BulkTenantRoleUserAssignFailureReasons.NotFound,
			TenantRoleUserAssignStatus.MaxRolesPerUserExceeded => BulkTenantRoleUserAssignFailureReasons.MaxRolesExceeded,
			TenantRoleUserAssignStatus.Assigned => throw new InvalidOperationException("Assigned is not a failure"),
			_ => throw new ArgumentOutOfRangeException(nameof(status), status, null),
		};
	}
}
