
using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Account.Services;

public sealed record ChangeOwnPasswordArgs(
	Guid UserId,
	Guid CurrentSessionId,
	string CurrentPassword,
	string NewPassword
);

public abstract record ChangeOwnPasswordResult {
	public sealed record Success() : ChangeOwnPasswordResult;
	public sealed record UserNotFound() : ChangeOwnPasswordResult;
	public sealed record CurrentPasswordIncorrect() : ChangeOwnPasswordResult;
	public sealed record NewPasswordSameAsCurrent() : ChangeOwnPasswordResult;
}

public interface IAccountPasswordService {
	/// <summary>
	/// Replaces the user's password once the current one is proven, then signs out
	/// every other ordinary session of the user. The session that made the change
	/// stays signed in. The new hash and the revocation commit together or not at all.
	/// Impersonation sessions that target the user are kept on purpose: they are
	/// staff-owned, short-lived and bound to one tenant, and were not opened with
	/// the user's credential.
	/// </summary>
	Task<ChangeOwnPasswordResult> ChangeOwnPasswordAsync(
		ChangeOwnPasswordArgs args,
		CancellationToken cancellationToken = default
	);
}

/// <summary>
/// Reads the user and writes the password and the sessions through the shared
/// query helpers (no other domain service is injected), and owns the transaction
/// around both writes (services own transactions, api-module-structure.md). The password lives on the shared <c>User</c> identity, so the same rule serves
/// every surface that lets a signed-in user change their own credential.
/// </summary>
[Service(ServiceLifetime.Scoped)]
public class AccountPasswordService : IAccountPasswordService {
	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;
	private readonly IHttpContextAccessor _HttpContextAccessor;

	public AccountPasswordService(
		AppDbContext dbContext,
		IJobEnqueuer jobEnqueuer,
		IHttpContextAccessor httpContextAccessor
	) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
		this._HttpContextAccessor = httpContextAccessor;
	}

	public async Task<ChangeOwnPasswordResult> ChangeOwnPasswordAsync(
		ChangeOwnPasswordArgs args,
		CancellationToken cancellationToken = default
	) {
		var user = await this._DbContext.User
			.AsNoTracking()
			.FirstOrDefaultAsync(u => u.Id == args.UserId, cancellationToken);
		if (user is null) {
			return new ChangeOwnPasswordResult.UserNotFound();
		}

		var verification = PasswordUtils.VerifyPassword(
			args.CurrentPassword,
			user.Password
		);
		if (!verification.Matches) {
			return new ChangeOwnPasswordResult.CurrentPasswordIncorrect();
		}

		// The current password is now proven, so comparing the plain values is safe.
		if (string.Equals(args.CurrentPassword, args.NewPassword, StringComparison.Ordinal)) {
			return new ChangeOwnPasswordResult.NewPasswordSameAsCurrent();
		}

		// One transaction: if the revocation or the audit entry fails, the password
		// must not change.
		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		// Compare-and-swap on the stored hash: a concurrent reset or change makes the
		// password the caller proved stale, and it must not be overwritten.
		var swapped = await this._DbContext.User.ReplacePasswordHashIfUnchangedAsync(
			args.UserId,
			user.Password,
			PasswordUtils.HashPassword(args.NewPassword),
			cancellationToken
		);
		if (!swapped) {
			return new ChangeOwnPasswordResult.CurrentPasswordIncorrect();
		}

		var revoked = await this._DbContext.Session
			.WhereOtherRegularSessionsOfUser(args.UserId, args.CurrentSessionId)
			.ExecuteDeleteAsync(cancellationToken);

		// The entry joins the same transaction as the change it records: a failed
		// insert rolls the password swap and the session revocation back.
		var httpContext = this._HttpContextAccessor.HttpContext;
		_ = this._DbContext.AuditLog.Add(
			AuditLog.CreateEntry(
				userId: args.UserId,
				action: AccountAuditActions.Account.Password.Changed,
				targetId: args.UserId,
				details: new { RevokedSessionCount = revoked },
				ipAddress: httpContext?.Connection.RemoteIpAddress?.ToString(),
				userAgent: httpContext?.Request.Headers.UserAgent.ToString()
			)
		);
		// The notice joins the transaction: both commit or neither does.
		await this._JobEnqueuer.EnqueueAsync(
			AuthEmailJobs.PasswordChangedNotificationV1,
			new AccountNotificationEmailPayload { UserId = args.UserId },
			cancellationToken: CancellationToken.None
		);
		await this._DbContext.SaveChangesAsync(CancellationToken.None);
		await transaction.CommitAsync(CancellationToken.None);

		return new ChangeOwnPasswordResult.Success();
	}
}
