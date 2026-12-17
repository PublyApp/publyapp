using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Auth.Services;

namespace PublyApp.Api.Modules.Account.Services;

/// <summary>One of the user's own live sessions. Never carries the token or anything derived from it.</summary>
public sealed record OwnSessionData(
	Guid Id,
	string? UserAgent,
	DateTime CreatedAt,
	DateTime? LastSeenAt,
	bool IsCurrent
);

public sealed record CloseOwnSessionArgs(Guid UserId, Guid SessionId, Guid CurrentSessionId);

public enum CloseOwnSessionResult {
	Closed,
	NotFound,
	IsCurrentSession,
}

public interface IAccountSessionService {
	/// <summary>
	/// The user's live ordinary sessions, most recently active first. Impersonation
	/// sessions are never listed.
	/// </summary>
	Task<IReadOnlyList<OwnSessionData>> ListOwnSessionsAsync(
		Guid userId,
		Guid currentSessionId,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// Deletes one live ordinary session of the user. A session id that is not the
	/// user's (or is an impersonation session, or has expired) is <c>NotFound</c>, the
	/// same answer as an unknown id. The current session is refused: it ends through
	/// the sign-out route.
	/// </summary>
	Task<CloseOwnSessionResult> CloseOwnSessionAsync(
		CloseOwnSessionArgs args,
		CancellationToken cancellationToken = default
	);

	/// <summary>Deletes every other ordinary session of the user. Returns how many were closed.</summary>
	Task<int> CloseOtherSessionsAsync(
		Guid userId,
		Guid currentSessionId,
		CancellationToken cancellationToken = default
	);
}

/// <summary>
/// Reads and deletes sessions through the shared <see cref="SessionQueries"/> rules (no other
/// domain service is injected); every statement is scoped to the caller's user id, so a session
/// id of another user can never be touched.
/// </summary>
[Service(ServiceLifetime.Scoped)]
public class AccountSessionService : IAccountSessionService {
	private readonly AppDbContext _DbContext;

	public AccountSessionService(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<IReadOnlyList<OwnSessionData>> ListOwnSessionsAsync(
		Guid userId,
		Guid currentSessionId,
		CancellationToken cancellationToken = default
	) {
		// Projected to the safe columns only: the token never leaves the database.
		return await this._DbContext.Session
			.AsNoTracking()
			.WhereLiveRegularSessionsOfUser(userId, DateTime.UtcNow)
			.OrderByDescending(s => s.LastSeenAt ?? s.CreatedAt)
			.ThenBy(s => s.Id)
			.Select(s => new OwnSessionData(
				s.Id ?? Guid.Empty, s.UserAgent, s.CreatedAt, s.LastSeenAt, s.Id == currentSessionId
			))
			.ToListAsync(cancellationToken);
	}

	public async Task<CloseOwnSessionResult> CloseOwnSessionAsync(
		CloseOwnSessionArgs args,
		CancellationToken cancellationToken = default
	) {
		// The current session is excluded from the delete itself; it is only named afterwards,
		// and it is always the caller's own, so no answer reveals another user's session.
		var deleted = await this._DbContext.Session
			.WhereLiveRegularSessionsOfUser(args.UserId, DateTime.UtcNow)
			.Where(s => s.Id == args.SessionId && s.Id != args.CurrentSessionId)
			.ExecuteDeleteAsync(cancellationToken);
		if (deleted > 0) {
			return CloseOwnSessionResult.Closed;
		}

		return args.SessionId == args.CurrentSessionId
			? CloseOwnSessionResult.IsCurrentSession
			: CloseOwnSessionResult.NotFound;
	}

	public async Task<int> CloseOtherSessionsAsync(
		Guid userId,
		Guid currentSessionId,
		CancellationToken cancellationToken = default
	) {
		// Same live rule as the list, so the count matches the rows the user saw.
		return await this._DbContext.Session
			.WhereLiveRegularSessionsOfUser(userId, DateTime.UtcNow)
			.Where(s => s.Id != currentSessionId)
			.ExecuteDeleteAsync(cancellationToken);
	}
}
