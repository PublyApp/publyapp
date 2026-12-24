using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Auth.Services;

/// <summary>
/// Owns the #809 password-reset request as ONE <see cref="AppDbContext"/> transaction
/// (design §5.4/F6). The shipped handler committed token issuance via
/// <c>UserService.UpdateUserAsync</c> and then fire-and-forgot the email — a lost email
/// left a valid-but-unusable token. Here the token reuse/issue AND the
/// <c>email.password-reset.v1</c> enqueue share one transaction: both commit together or
/// neither does (rollback in both directions, §9). The enqueuer's insert joins this
/// context and its transactional NOTIFY fires at commit. Response semantics are
/// unchanged — the handler still returns a constant shape, so there is no
/// user-enumeration signal (a missing/unverified user is a committed no-op here).
/// </summary>
public interface IPasswordResetService {
	Task RequestAsync(string email, CancellationToken cancellationToken = default);

	/// <summary>
	/// Completes a reset: the new hash, the token consumption and the revocation of
	/// every session of the user commit together or not at all. A token submitted
	/// twice concurrently is consumed once.
	/// </summary>
	Task<PasswordResetOutcome> ResetAsync(
		ResetPasswordArgs args,
		CancellationToken cancellationToken = default
	);
}

public sealed record ResetPasswordArgs(string Email, string Token, string NewPassword);

public abstract record PasswordResetOutcome {
	public sealed record Success() : PasswordResetOutcome;
	public sealed record InvalidToken() : PasswordResetOutcome;
}

[Service(ServiceLifetime.Scoped)]
public sealed class PasswordResetService : IPasswordResetService {
	// Distinguishes a reset-link change from a signed-in change in the shared
	// account.password.changed audit entry.
	private const string _AuditSource = "PasswordResetLink";

	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;
	private readonly IHttpContextAccessor _HttpContextAccessor;

	public PasswordResetService(
		AppDbContext dbContext,
		IJobEnqueuer jobEnqueuer,
		IHttpContextAccessor httpContextAccessor
	) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
		this._HttpContextAccessor = httpContextAccessor;
	}

	public async Task RequestAsync(string email, CancellationToken cancellationToken = default) {
		var canonicalEmail = email.Trim().ToLowerInvariant();

		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		// Serialize the read/decide/write sequence on the identity row. Without this lock,
		// concurrent requests can both observe no live token and enqueue different links.
		await this._DbContext.Database.ExecuteSqlAsync(
			$"""
			SELECT 1
			FROM users
			WHERE email = {canonicalEmail} AND NOT is_deleted
			FOR UPDATE
			""",
			cancellationToken
		);

		var userQuery =
			from candidate in this._DbContext.User
			where candidate.Email == canonicalEmail && !candidate.IsDeleted
			select candidate;
		var user = await userQuery.FirstOrDefaultAsync(cancellationToken);

		// Constant-shape no-op for a missing or unverified user (no enumeration signal).
		if (user is null || !user.IsVerified) {
			await transaction.CommitAsync(cancellationToken);
			return;
		}

		// r6-F5 parity: a still-live token is reused rather than rotated; otherwise a
		// fresh token is issued. BOTH branches now persist (via the enqueuer's SaveChanges
		// on this same context), replacing the shipped reuse-branch-persists-nothing gap.
		bool hasLiveToken = user.PasswordResetToken is not null
			&& user.PasswordResetTokenExpiresAt is { } existingExpiresAt
			&& existingExpiresAt > DateTime.UtcNow;

		if (!hasLiveToken) {
			var env = AppEnvironment.Instance;
			user.PasswordResetToken = CryptoUtils.RandomString(env.PASSWORD_RESET_TOKEN_LENGTH);
			user.PasswordResetTokenExpiresAt =
				DateTime.UtcNow.AddDays(env.PASSWORD_RESET_TOKEN_VALIDITY_DURATION);
		}

		await this._JobEnqueuer.EnqueueAsync(
			AuthEmailJobs.PasswordResetV1,
			new PasswordResetEmailPayload { UserId = user.GetRequiredId() },
			cancellationToken: cancellationToken
		);

		await transaction.CommitAsync(cancellationToken);
	}

	public async Task<PasswordResetOutcome> ResetAsync(
		ResetPasswordArgs args,
		CancellationToken cancellationToken = default
	) {
		var user = await this._DbContext.User
			.AsNoTracking()
			.FirstOrDefaultAsync(u => u.PasswordResetToken == args.Token, cancellationToken);
		if (user?.Id is not { } userId
			|| !string.Equals(user.Email, args.Email, StringComparison.OrdinalIgnoreCase)) {
			return new PasswordResetOutcome.InvalidToken();
		}

		var newHash = PasswordUtils.HashPassword(args.NewPassword);

		// One transaction: if the revocation or the audit entry fails, the token
		// stays usable and the old password stays valid.
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		var consumed = await this._DbContext.User.ConsumeResetTokenAndSetPasswordAsync(
			userId,
			args.Token,
			newHash,
			cancellationToken
		);
		if (!consumed) {
			return new PasswordResetOutcome.InvalidToken();
		}

		var revokedSessionCount = await this._DbContext.Session
			.WhereSessionsOfUser(userId)
			.ExecuteDeleteAsync(cancellationToken);

		// The entry joins the same transaction as the change it records: a failed
		// insert rolls the password and the token consumption back, so an answer
		// that reports an error never leaves a changed password behind.
		var httpContext = this._HttpContextAccessor.HttpContext;
		_ = this._DbContext.AuditLog.Add(
			AuditLog.CreateEntry(
				userId: userId,
				action: AccountAuditActions.Account.Password.Changed,
				targetId: userId,
				details: new {
					RevokedSessionCount = revokedSessionCount,
					Source = PasswordResetService._AuditSource
				},
				ipAddress: httpContext?.Connection.RemoteIpAddress?.ToString(),
				userAgent: httpContext?.Request.Headers.UserAgent.ToString()
			)
		);
		// Not the request token: once the writes succeed, a client disconnect must not
		// leave a changed password without its entry, its revocation or the notification.
		// The notice joins the transaction: both commit or neither does.
		await this._JobEnqueuer.EnqueueAsync(
			AuthEmailJobs.PasswordResetNotificationV1,
			new AccountNotificationEmailPayload { UserId = userId },
			cancellationToken: CancellationToken.None
		);
		await this._DbContext.SaveChangesAsync(CancellationToken.None);
		await transaction.CommitAsync(CancellationToken.None);

		return new PasswordResetOutcome.Success();
	}
}
