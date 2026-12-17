using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

/// <summary>
/// HTTP problems shared by the tenant revoke and resend routes, so a refusal has one status,
/// one detail and one translation key whichever action raised it.
/// </summary>
public static class TenantInvitationActionProblems {
	public static AppNotFoundHttpResult NotFound() {
		return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
	}

	public static AppBadRequestHttpResult MalformedId() {
		return TypedProblems.BadRequest("Invalid invitationId", ResponseKeys.MalformedId);
	}

	public static AppForbiddenHttpResult Forbidden() {
		return TypedProblems.Forbidden(
			"Only a full-access member of this tenant can assign the full-access role",
			ResponseKeys.Forbidden
		);
	}

	public static AppConflictHttpResult NotPending(InvitationNotPendingReason reason) {
		return reason switch {
			InvitationNotPendingReason.Accepted => TypedProblems.Conflict(
				"This invitation has already been accepted",
				ResponseKeys.InvitationTokenAlreadyAccepted
			),
			InvitationNotPendingReason.Revoked => TypedProblems.Conflict(
				"This invitation has been revoked",
				ResponseKeys.InvitationTokenRevoked
			),
			InvitationNotPendingReason.Expired => TypedProblems.Conflict(
				"This invitation has expired",
				ResponseKeys.InvitationTokenExpired
			),
			_ => throw new InvalidOperationException("Unsupported invitation state"),
		};
	}
}
