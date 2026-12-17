using PublyApp.Api.Modules.Auth.Entities;

namespace PublyApp.Api.Modules.Auth.Services;

public static class SessionQueries {
	/// <summary>
	/// The single rule for "the other sessions closed by a credential change": every
	/// ordinary (non-impersonation) session of the user except the one that made the
	/// change. Impersonation sessions are never matched.
	/// </summary>
	public static IQueryable<Session> WhereOtherRegularSessionsOfUser(
		this IQueryable<Session> source,
		Guid userId,
		Guid keepSessionId
	) {
		return source.Where(s => s.UserId == userId
			&& s.Id != keepSessionId
			&& !s.IsImpersonation);
	}

	/// <summary>
	/// The single rule for "the sessions a user may see and close themselves": their
	/// ordinary (non-impersonation) sessions that have not expired. Impersonation
	/// sessions belong to staff and are never matched.
	/// </summary>
	public static IQueryable<Session> WhereLiveRegularSessionsOfUser(
		this IQueryable<Session> source,
		Guid userId,
		DateTime utcNow
	) {
		return source.Where(s => s.UserId == userId
			&& !s.IsImpersonation
			&& s.ExpiresAt > utcNow);
	}

	/// <summary>
	/// Every session of the user, impersonation ones included: a password reset is
	/// anonymous, so nothing is kept and a stolen token must not outlive it (#1498).
	/// </summary>
	public static IQueryable<Session> WhereSessionsOfUser(
		this IQueryable<Session> source,
		Guid userId
	) {
		return source.Where(s => s.UserId == userId);
	}
}
