using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

/// <summary>HTTP problems shared by the tenant revoke and resend routes.</summary>
public static class TenantInvitationActionProblems {
	public static AppNotFoundHttpResult NotFound() {
		return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
	}

	public static AppBadRequestHttpResult MalformedId() {
		return TypedProblems.BadRequest("Invalid invitationId", ResponseKeys.MalformedId);
	}

	public static AppForbiddenHttpResult Forbidden() {
		return TypedProblems.Forbidden(
			"Only a member with full access can cancel or resend an invitation that gives full access",
			ResponseKeys.CannotActOnOwnerInvitation
		);
	}

	public static AppForbiddenHttpResult CannotGrantUnheldPermissions() {
		return TypedProblems.Forbidden(
			"You cannot give a role that has permissions you do not have",
			ResponseKeys.CannotGiveRoleWithUnheldPermissions
		);
	}

	public static AppConflictHttpResult NotPending(InvitationNotPendingReason reason) {
		var (detail, key) = reason switch {
			InvitationNotPendingReason.Accepted => (
				"This invitation has already been accepted", ResponseKeys.InvitationTokenAlreadyAccepted),
			InvitationNotPendingReason.Revoked => (
				"This invitation has been revoked", ResponseKeys.InvitationTokenRevoked),
			InvitationNotPendingReason.Expired => (
				"This invitation has expired", ResponseKeys.InvitationTokenExpired),
			_ => throw new InvalidOperationException("Unsupported invitation state"),
		};
		return TypedProblems.Conflict(detail, key);
	}
}
