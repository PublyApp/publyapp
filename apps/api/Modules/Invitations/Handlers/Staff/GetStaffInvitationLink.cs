using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Handlers.Tenant;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public class GetStaffInvitationLinkResult {
	public required string Link { get; init; }
}

public sealed class GetStaffInvitationLink {
	public static async Task<Results<
		Ok<GetStaffInvitationLinkResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string invitationId,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IStaffInvitationGuard invitationGuard,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(invitationId, out var invitationIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid invitationId",
				ResponseKeys.MalformedId
			);
		}

		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		if ((await invitationGuard.FindRefusedAsync(actorUserId, [invitationIdGuid], cancellationToken)).Count > 0) {
			return TypedProblems.Forbidden(StaffInvitationGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var invitation = await invitationQueryService.GetStaffInvitationByIdAsync(
			invitationIdGuid,
			cancellationToken
		);

		if (invitation is null) {
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		}

		if (!await invitationGuard.HoldsRolePermissionsAsync(actorUserId, invitationIdGuid, cancellationToken)) {
			return Users.Handlers.TenantInvitationRefusalProblems.CannotGrantUnheldPermissions();
		}

		// Only pending invitations can expose a link.
		var notPendingReason = invitation.GetNotPendingReason(DateTime.UtcNow);
		if (notPendingReason is not null) {
			return TenantInvitationActionProblems.NotPending(notPendingReason.Value);
		}

		// The link is a credential: every read leaves a trace.
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: InvitationAuditActions.Invitation.LinkRead,
				TargetId: invitationIdGuid
			),
			cancellationToken
		);

		var link = AuthUtils.CreateAcceptInvitationUrl(invitation.Token, invitation.Email);

		return TypedResults.Ok(new GetStaffInvitationLinkResult { Link = link });
	}
}
