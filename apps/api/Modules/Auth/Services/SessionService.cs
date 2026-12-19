using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Users.Services;

using UserNs = PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Auth.Services;

public class SessionData {
	public required Session Session { get; set; }
	public required UserNs.User User { get; set; }
}

/// <param name="UserId">The user who proved the password.</param>
/// <param name="VerifiedHash">The stored hash the password was checked against.</param>
/// <param name="UpgradedHash">The re-hashed password to store, or null when no rehash is due.</param>
public sealed record VerifiedPasswordSessionArgs(Guid UserId, string VerifiedHash, string? UpgradedHash);

public interface ISessionService {
	/// <summary>
	/// Opens the session of a sign-in whose password was checked against
	/// <c>VerifiedHash</c>. In one transaction the user row is updated first, only
	/// while the stored hash is still that one, then the session is inserted; a
	/// reset or own-password change that committed in between leaves no row to update
	/// and returns <c>null</c>, so a session proven with the old password is never opened.
	/// </summary>
	Task<Session?> CreateSessionForVerifiedPasswordAsync(VerifiedPasswordSessionArgs args, CancellationToken cancellationToken = default);
	Task<Session> CreateSessionForUser(UserNs.User user, CancellationToken cancellationToken = default);
	Task<SessionData?> GetSessionByToken(string token, CancellationToken cancellationToken = default);

	/// <summary>
	/// Physically deletes the ordinary (non-impersonation) session row
	/// matching the given token. Returns <c>true</c> when a row was deleted,
	/// <c>false</c> when no ordinary session matched (the token may be an
	/// impersonation session, or the session was already consumed).
	///
	/// The delete is constrained by token AND <c>IsImpersonation == false</c>
	/// in a single atomic statement — no SELECT+DELETE race and never touches
	/// impersonation sessions.
	/// </summary>
	Task<bool> RevokeRegularSessionForTokenAsync(string token, CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public class SessionService : ISessionService {
	private readonly AppDbContext _DbContext;
	private readonly AppEnvironment _Environment;
	private readonly IHttpContextAccessor _HttpContextAccessor;
	private readonly ILogger<SessionService> _Logger;

	public SessionService(
		AppDbContext dbContext,
		AppEnvironment environment,
		IHttpContextAccessor httpContextAccessor,
		ILogger<SessionService> logger
	) {
		this._DbContext = dbContext;
		this._Environment = environment;
		this._HttpContextAccessor = httpContextAccessor;
		this._Logger = logger;
	}

	public async Task<Session> CreateSessionForUser(UserNs.User user, CancellationToken cancellationToken = default) {
		if (user.Id is null) {
			throw new InvalidOperationException("Cannot create session for user without persisted identifier.");
		}

		var result = await this._DbContext.Session.AddAsync(this._NewSession(user.Id.Value), cancellationToken);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		// Impersonation sessions never come through here, so this is a real sign-in.
		var signedInAt = DateTime.UtcNow;
		_ = await this._DbContext.User
			.Where(u => u.Id == user.Id)
			.ExecuteUpdateAsync(
				setters => setters.SetProperty(u => u.LastSignInAt, signedInAt),
				cancellationToken
			);
		user.LastSignInAt = signedInAt;

		return result.Entity;
	}

	public async Task<Session?> CreateSessionForVerifiedPasswordAsync(
		VerifiedPasswordSessionArgs args,
		CancellationToken cancellationToken = default
	) {
		// The PBKDF2 check already ran, outside this transaction: no lock is held while hashing.
		await using var transaction = await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		var signedIn = await this._DbContext.User.MarkSignedInIfPasswordUnchangedAsync(
			args.UserId,
			args.VerifiedHash,
			args.UpgradedHash,
			DateTime.UtcNow,
			cancellationToken
		);
		if (!signedIn) {
			return null;
		}

		var result = await this._DbContext.Session.AddAsync(this._NewSession(args.UserId), cancellationToken);
		await this._DbContext.SaveChangesAsync(cancellationToken);
		await transaction.CommitAsync(cancellationToken);

		return result.Entity;
	}

	private Session _NewSession(Guid userId) {
		return new Session {
			UserId = userId,
			Token = CryptoUtils.RandomString(32),
			ExpiresAt = DateTime.UtcNow.AddDays(this._Environment.SESSION_EXPIRY_DAYS),
			UserAgent = Session.BoundUserAgent(
				this._HttpContextAccessor.HttpContext?.Request.Headers.UserAgent.ToString()
			),
		};
	}

	public async Task<SessionData?> GetSessionByToken(string token, CancellationToken cancellationToken = default) {
		var utcNow = DateTime.UtcNow;

		var query =
			from s in this._DbContext.Session
			join u in this._DbContext.User on s.UserId equals u.Id
			where s.Token == token
			select new { Session = s, User = u };

		var result = await query.FirstOrDefaultAsync(cancellationToken);

		if (result is null) {
			return null;
		}

		if (result.Session.ExpiresAt <= utcNow) {
			await this._DbContext.Session
				.Where(s => s.Token == token && s.ExpiresAt <= utcNow)
				.ExecuteDeleteAsync(cancellationToken);

			return null;
		}

		// Runtime filtering
		if (result.User.IsDeleted || result.User.IsSuspended() || !result.User.IsVerified) {
			return null;
		}

		await this._RefreshLastSeenBestEffortAsync(result.Session, utcNow, cancellationToken);

		return new SessionData {
			Session = result.Session,
			User = result.User,
		};
	}

	// At most one write per session per refresh interval, decided from the row already read
	// (no extra read); a failure here never fails the authenticated request.
	private async Task _RefreshLastSeenBestEffortAsync(
		Session session,
		DateTime utcNow,
		CancellationToken cancellationToken
	) {
		if (session.IsImpersonation || !session.IsLastSeenStale(utcNow)) {
			return;
		}

		try {
			var staleBefore = utcNow - Session.LastSeenRefreshInterval;
			_ = await this._DbContext.Session
				.Where(s => s.Id == session.Id && (s.LastSeenAt == null || s.LastSeenAt <= staleBefore))
				.ExecuteUpdateAsync(
					setters => setters.SetProperty(s => s.LastSeenAt, utcNow),
					cancellationToken
				);
		} catch (Exception ex) when (ex is not OperationCanceledException) {
			if (this._Logger.IsEnabled(LogLevel.Warning)) {
				this._Logger.LogWarning(ex, "Could not refresh the session last-seen time");
			}
		}
	}

	/// <inheritdoc />
	public async Task<bool> RevokeRegularSessionForTokenAsync(
		string token,
		CancellationToken cancellationToken = default
	) {
		// Single atomic delete constrained by token AND ordinary-session
		// type. This is free of the SELECT+DELETE race (two concurrent
		// revocations can't collide on a tracked entity) and never touches
		// impersonation sessions — a valid impersonation token remains usable
		// after this operation and no `impersonation.ended` audit action is
		// emitted (that is handled elsewhere, not here).
		var affectedRows = await this._DbContext.Session
			.Where(s => s.Token == token && !s.IsImpersonation)
			.ExecuteDeleteAsync(cancellationToken);

		return affectedRows > 0;
	}
}
