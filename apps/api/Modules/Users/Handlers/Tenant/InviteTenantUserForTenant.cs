using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Handlers.Staff;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// Tenant self-service invitation. Eligibility and the escalation check live in
/// <see cref="IInvitationService.IssueTenantInvitationAsync"/>; this handler only builds the actor
/// from the authenticated request (tenant id from the membership-verified auth context, never
/// from the body), calls the entry and maps each refusal. The body and validator are the staff
/// single-invite ones.
/// </summary>
public sealed class InviteTenantUserForTenant {
	public static async Task<Results<
		Created<InvitationCreatedForTenant>,
		AppBadRequestHttpResult,
		AppValidationProblemHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromBody] CreateInvitationForTenantAsStaffBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationService invitationService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var email = body.Email.GetValueAsString().ToCleanEmailAddress();
		var roleIds = body.RoleIds.ToGuidArrayOrEmpty();
		var actorUserId = authContext.GetRequiredTenantAccount().UserId;

		var result = await invitationService.IssueTenantInvitationAsync(
			new IssueTenantInvitationArgs(
				Email: email,
				TenantId: tenantId,
				RoleIds: roleIds,
				Actor: RoleAssignmentActor.InTenant(actorUserId, tenantId)
			),
			cancellationToken
		);

		if (result is not IssueTenantInvitationResult.Success success) {
			return InviteTenantUserForTenant._MapRefusal(result);
		}

		var invitationId = success.Invitation.GetRequiredId();
		await auditLogService.LogTenantInvitationCreatedAsync(
			actorUserId,
			invitationId,
			email,
			tenantId,
			roleIds,
			cancellationToken
		);

		return TypedResults.Created(
			(string?)null,
			new InvitationCreatedForTenant {
				InvitationId = invitationId,
				ExpiresAt = success.Invitation.ExpiresAt
			}
		);
	}

	private static Results<
		Created<InvitationCreatedForTenant>,
		AppBadRequestHttpResult,
		AppValidationProblemHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	> _MapRefusal(IssueTenantInvitationResult result) {
		return result switch {
			IssueTenantInvitationResult.Forbidden
				=> TenantMemberRefusalProblems.CannotGrantFullAccess(),
			IssueTenantInvitationResult.CannotGrantUnheldPermissions
				=> TenantInvitationRefusalProblems.CannotGrantUnheldPermissions(),
			IssueTenantInvitationResult.InvalidRoles invalid
				=> TenantInvitationRefusalProblems.InvalidRoles(invalid.MissingRoleIds),
			IssueTenantInvitationResult.TooManyRoles tooMany
				=> TenantInvitationRefusalProblems.TooManyRoles(tooMany),
			IssueTenantInvitationResult.SeatLimitReached full
				=> TenantInvitationRefusalProblems.SeatLimitReached(full.Limit),
			IssueTenantInvitationResult.TenantNotFound
				=> TenantInvitationRefusalProblems.TenantNotFound(),
			IssueTenantInvitationResult.HasStaffAccount
				=> TenantInvitationRefusalProblems.HasStaffAccount(),
			IssueTenantInvitationResult.AlreadyMember => TypedProblems.Conflict(
				"User is already member of tenant",
				ResponseKeys.UserAlreadyMemberOfTenant
			),
			IssueTenantInvitationResult.PendingExists => TypedProblems.Conflict(
				"Pending invitation exists for this tenant",
				ResponseKeys.PendingInvitationExists
			),
			_ => throw new InvalidOperationException(
				"Tenant invitation issuance returned an unsupported result"
			),
		};
	}
}
