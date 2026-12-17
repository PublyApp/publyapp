using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.Account.Services;
using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

public class CloseOtherSessionsResult {
	public int ClosedCount { get; set; }
}

public sealed class CloseOtherSessionsForTenant {
	public static async Task<Results<
		Ok<CloseOtherSessionsResult>,
		AppForbiddenHttpResult
	>> Handle(
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAccountSessionService accountSessionService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		if (OwnSessionsCaller.Resolve(authContext, out var userId, out var currentSessionId) is { } refusal) {
			return refusal;
		}

		var closed = await accountSessionService.CloseOtherSessionsAsync(
			userId,
			currentSessionId,
			cancellationToken
		);

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: userId,
				Action: AccountAuditActions.Account.Session.OthersRevoked,
				TargetId: userId,
				Details: new { ClosedCount = closed }
			),
			cancellationToken
		);

		return TypedResults.Ok(new CloseOtherSessionsResult { ClosedCount = closed });
	}
}
