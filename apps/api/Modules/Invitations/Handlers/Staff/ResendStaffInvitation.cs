using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Handlers.Tenant;
using PublyApp.Api.Modules.Invitations.Jobs;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public sealed class ResendStaffInvitation {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string invitationId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IStaffInvitationGuard invitationGuard,
		[FromServices] IJobEnqueuer jobEnqueuer,
		[FromServices] ILogger<ResendStaffInvitation> logger,
		CancellationToken cancellationToken = default
	) {
		var account = authContext.GetRequiredStaffAccount();

		if (!Guid.TryParse(invitationId, out var invitationIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid invitationId",
				ResponseKeys.MalformedId
			);
		}

		if ((await invitationGuard.FindRefusedAsync(account.UserId, [invitationIdGuid], cancellationToken)).Count > 0) {
			return TypedProblems.Forbidden(StaffInvitationGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var invitation = await invitationQueryService.GetStaffInvitationByIdAsync(
			invitationIdGuid,
			cancellationToken
		);

		if (invitation is null) {
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		}

		if (!await invitationGuard.HoldsRolePermissionsAsync(account.UserId, invitationIdGuid, cancellationToken)) {
			return Users.Handlers.TenantInvitationRefusalProblems.CannotGrantUnheldPermissions();
		}

		// Only pending invitations can be resent.
		var notPendingReason = invitation.GetNotPendingReason(DateTime.UtcNow);
		if (notPendingReason is not null) {
			return TenantInvitationActionProblems.NotPending(notPendingReason.Value);
		}

		await jobEnqueuer.EnqueueAsync(
			InvitationEmailJobs.StaffInvitationV1,
			new StaffInvitationEmailPayload { InvitationId = invitation.GetRequiredId() },
			cancellationToken: cancellationToken
		);

		// Same entry as the tenant twin; a staff invitation belongs to no tenant,
		// so the scope is Staff and the details carry no token or link. The e-mail
		// job is already saved above, so audit persistence is best-effort and not
		// request-scoped: a failed entry must not report an error for a resend that
		// happened, nor a client disconnect lose the entry.
		try {
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: InvitationAuditActions.Invitation.Resent,
					TargetId: invitation.GetRequiredId(),
					Details: new { Scope = "Staff" }
				),
				CancellationToken.None
			);
		} catch (Exception ex) {
			logger.LogWarning(
				ex,
				"Failed to write audit log for staff invitation resend {InvitationId} "
				+ "by staff user {UserId}",
				invitation.GetRequiredId(),
				account.UserId
			);
		}

		return TypedResults.Ok(
			ApiResponse.Create(
				"Invitation email resent successfully",
				ResponseKeys.InvitationResent
			)
		);
	}
}
