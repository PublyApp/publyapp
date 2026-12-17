using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.Account.Services;
using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

public sealed class CloseOwnSessionForTenant {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppForbiddenHttpResult,
		AppNotFoundHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string sessionId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAccountSessionService accountSessionService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		if (OwnSessionsCaller.Resolve(authContext, out var userId, out var currentSessionId) is { } refusal) {
			return refusal;
		}

		if (!Guid.TryParse(sessionId, out var sessionIdGuid)) {
			return TypedProblems.BadRequest("Invalid session ID", ResponseKeys.MalformedId);
		}

		var result = await accountSessionService.CloseOwnSessionAsync(
			new CloseOwnSessionArgs(userId, sessionIdGuid, currentSessionId),
			cancellationToken
		);

		switch (result) {
			case CloseOwnSessionResult.Closed:
				await auditLogService.LogAsync(
					new CreateAuditLogArgs(
						UserId: userId,
						Action: AccountAuditActions.Account.Session.Revoked,
						TargetId: sessionIdGuid
					),
					cancellationToken
				);
				return TypedResults.Ok(
					ApiResponse.Create("Session revoked successfully", ResponseKeys.SessionRevoked)
				);
			case CloseOwnSessionResult.IsCurrentSession:
				return TypedProblems.Conflict(
					"The current session cannot be closed here; sign out instead",
					ResponseKeys.CurrentSessionCannotBeClosed
				);
			case CloseOwnSessionResult.NotFound:
				return TypedProblems.NotFound("Session not found", ResponseKeys.NotFound);
			default:
				throw new InvalidOperationException(
					$"Unhandled CloseOwnSessionResult: {result}"
				);
		}
	}
}
