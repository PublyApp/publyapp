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
using PublyApp.Api.Modules.Users.Services;
using PublyApp.Api.Modules.Users.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

public record ReplaceTenantUserRolesBody {
	// JsonElement, like the invite body: a missing or malformed field reaches the validator
	// and answers the repo-standard 422 instead of a deserialization 400.
	public JsonElement RoleIds { get; init; }

	/// <summary>The roles the editor opened with: if they differ from the live ones under the lock, nothing is written (409). Required: an editor that omits it would silently overwrite a concurrent change.</summary>
	public JsonElement ExpectedRoleIds { get; init; }
}

public class ReplaceTenantUserRolesBodyValidator : AbstractValidator<ReplaceTenantUserRolesBody> {
	public ReplaceTenantUserRolesBodyValidator() {
		// At least one role: a member always keeps a level (the drawer says so too).
		this.RuleFor(x => x.RoleIds).MustBeRequiredGuidArray(
			fieldName: "RoleIds",
			itemName: "RoleId",
			maxCount: TenantInvitationValidationLimits.MaxRolesPerInvitation,
			nameInvalidItems: true
		);
		this.RuleFor(x => x.ExpectedRoleIds).MustBeRequiredGuidArrayAllowingEmpty(
			fieldName: "ExpectedRoleIds",
			itemName: "ExpectedRoleId",
			maxCount: TenantInvitationValidationLimits.MaxRolesPerInvitation
		);
	}
}

/// <summary>
/// Tenant self-service role change: the body is the member's WHOLE new role set, saved in one
/// transaction. The tenant id comes from the auth context, never the route or body. The Owner
/// rules (full-access actor needed to touch an Owner or grant the Owner role, last Owner stays)
/// live in the service, shared with suspend and remove; this handler only maps refusals.
/// </summary>
public sealed class ReplaceTenantUserRolesForTenant {
	public static async Task<Results<
		NoContent,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult,
		AppValidationProblemHttpResult
	>> Handle(
		[FromRoute] string userId,
		[FromBody] ReplaceTenantUserRolesBody body,
		[FromServices] ITenantUserMembershipService tenantUserMembershipService,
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

		var result = await tenantUserMembershipService.ReplaceTenantUserRolesAsync(
			new ReplaceTenantUserRolesArgs(
				new TenantMemberActionArgs(
					tenantId,
					userIdGuid,
					RoleAssignmentActor.InTenant(authContext.GetRequiredTenantAccount().UserId, tenantId)
				),
				body.RoleIds.ToGuidArray(),
				body.ExpectedRoleIds.ToGuidArray()
			),
			cancellationToken
		);

		return result switch {
			ReplaceTenantUserRolesResult.Success => TypedResults.NoContent(),
			ReplaceTenantUserRolesResult.NotFound => TenantMemberRefusalProblems.NotAMember(),
			ReplaceTenantUserRolesResult.InvalidRoles invalid
				=> TenantInvitationRefusalProblems.InvalidRoles(invalid.MissingRoleIds, ResponseKeys.MemberRolesGone),
			ReplaceTenantUserRolesResult.TooManyRoles tooMany
				=> TenantMemberRefusalProblems.TooManyRoles(tooMany.MaxRolesPerUser),
			ReplaceTenantUserRolesResult.CannotGrantFullAccess
				=> TenantMemberRefusalProblems.RolesOwnerReserved(),
			ReplaceTenantUserRolesResult.CannotGrantUnheldPermissions
				=> TenantInvitationRefusalProblems.CannotGrantUnheldPermissions(),
			ReplaceTenantUserRolesResult.ActorNotFullAccess
				=> TenantMemberRefusalProblems.CannotActOnOwner(),
			ReplaceTenantUserRolesResult.CannotRemoveLastAdmin
				=> TenantMemberRefusalProblems.LastAdminDemote(),
			ReplaceTenantUserRolesResult.RolesChangedMeanwhile
				=> TenantMemberRefusalProblems.RolesChangedMeanwhile(),
			_ => throw new InvalidOperationException(
				$"Unknown replace tenant user roles result: {result.GetType().Name}"
			),
		};
	}
}
