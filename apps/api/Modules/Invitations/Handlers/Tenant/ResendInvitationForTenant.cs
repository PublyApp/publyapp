using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

/// <summary>
/// Tenant self-service: a member resends the e-mail of a pending invitation of their own tenant. The tenant
/// id comes from the membership-verified auth context, never from the request.
/// </summary>
public sealed class ResendInvitationForTenant {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppForbiddenHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string invitationId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantInvitationResendService actionService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(invitationId, out var invitationIdGuid)) {
			return TenantInvitationActionProblems.MalformedId();
		}

		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException($"{nameof(authContext.TenantId)} is not a GUID");
		}

		var actorUserId = authContext.GetRequiredTenantAccount().UserId;
		var result = await actionService.ResendAsync(
			new TenantInvitationActionArgs(tenantId, actorUserId, invitationIdGuid),
			cancellationToken
		);

		if (result is TenantInvitationActionResult.NotFound) {
			return TenantInvitationActionProblems.NotFound();
		}
		if (result is TenantInvitationActionResult.Forbidden) {
			return TenantInvitationActionProblems.Forbidden();
		}
		if (result is TenantInvitationActionResult.CannotGrantUnheldPermissions) {
			return Users.Handlers.TenantInvitationRefusalProblems.CannotGrantUnheldPermissions();
		}
		if (result is TenantInvitationActionResult.NotPending notPending) {
			return TenantInvitationActionProblems.NotPending(notPending.Reason);
		}
		if (result is not TenantInvitationActionResult.Success) {
			throw new InvalidOperationException(
				$"Unknown invitation action result: {result.GetType().Name}"
			);
		}

		await auditLogService.LogTenantInvitationActionAsync(
			InvitationAuditActions.Invitation.Resent,
			actorUserId,
			invitationIdGuid,
			tenantId,
			cancellationToken
		);

		return TypedResults.Ok(
			ApiResponse.Create("Invitation email resent successfully", ResponseKeys.InvitationResent)
		);
	}
}
