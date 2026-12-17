using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Account.Services;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

public class OwnSessionResult {
	public Guid Id { get; set; }
	/// <summary>Raw, bounded User-Agent of the request that opened the session. Untrusted text.</summary>
	public string? UserAgent { get; set; }
	public DateTime CreatedAt { get; set; }
	public DateTime? LastSeenAt { get; set; }
	public bool IsCurrent { get; set; }
}

public sealed class ListOwnSessionsForTenant {
	public static async Task<Results<
		Ok<List<OwnSessionResult>>,
		AppForbiddenHttpResult
	>> Handle(
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAccountSessionService accountSessionService,
		CancellationToken cancellationToken
	) {
		if (OwnSessionsCaller.Resolve(authContext, out var userId, out var currentSessionId) is { } refusal) {
			return refusal;
		}

		var sessions = await accountSessionService.ListOwnSessionsAsync(
			userId,
			currentSessionId,
			cancellationToken
		);

		return TypedResults.Ok(
			sessions.Select(s => new OwnSessionResult {
				Id = s.Id,
				UserAgent = s.UserAgent,
				CreatedAt = s.CreatedAt,
				LastSeenAt = s.LastSeenAt,
				IsCurrent = s.IsCurrent,
			}).ToList()
		);
	}
}
