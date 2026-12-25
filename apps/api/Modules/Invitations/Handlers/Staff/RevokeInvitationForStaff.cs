using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public sealed class RevokeInvitationForStaff {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string invitationId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationRevokeService invitationRevokeService,
		[FromServices] IStaffInvitationGuard invitationGuard,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		var account = authContext.GetRequiredStaffAccount();

		// Validate invitationId format
		if (!Guid.TryParse(invitationId, out var invitationIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid invitationId",
				ResponseKeys.MalformedId
			);
		}

		if ((await invitationGuard.FindRefusedAsync(account.UserId, [invitationIdGuid], cancellationToken)).Count > 0) {
			return TypedProblems.Forbidden(StaffInvitationGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		RevokeInvitationForStaffResult result =
			await invitationRevokeService.RevokeInvitationForStaffAsync(
			invitationIdGuid,
			cancellationToken
		);

		if (result is RevokeInvitationForStaffResult.NotFound) {
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		}

		if (result is RevokeInvitationForStaffResult.AlreadyAccepted) {
			return TypedProblems.BadRequest(
				"Accepted invitations cannot be revoked",
				ResponseKeys.InvitationAlreadyAccepted
			);
		}

		if (result is not RevokeInvitationForStaffResult.Success) {
			throw new InvalidOperationException($"Unexpected revoke invitation result: {result}");
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: InvitationAuditActions.Invitation.Revoked,
				TargetId: invitationIdGuid
			),
			cancellationToken
		);

		return TypedResults.Ok(
			ApiResponse.Create(
				"Invitation revoked successfully",
				ResponseKeys.InvitationRevoked
			)
		);
	}
}
