
using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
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
	public sealed record Success(int RevokedSessionCount, string Email) : ChangeOwnPasswordResult;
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
/// Composes the user store and the session store and owns the transaction around
/// them (services own transactions, api-module-structure.md). The password lives on the shared <c>User</c> identity, so the same rule serves
/// every surface that lets a signed-in user change their own credential.
/// </summary>
[Service(ServiceLifetime.Scoped)]
public class AccountPasswordService : IAccountPasswordService {
	private readonly AppDbContext _DbContext;
	private readonly IUserService _UserService;
	private readonly ISessionService _SessionService;

	public AccountPasswordService(
		AppDbContext dbContext,
		IUserService userService,
		ISessionService sessionService
	) {
		this._DbContext = dbContext;
		this._UserService = userService;
		this._SessionService = sessionService;
	}

	public async Task<ChangeOwnPasswordResult> ChangeOwnPasswordAsync(
		ChangeOwnPasswordArgs args,
		CancellationToken cancellationToken = default
	) {
		var user = await this._UserService.GetUserByIdAsync(
			args.UserId,
			cancellationToken
		);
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

		// One transaction: if the revocation fails, the password must not change.
		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		// Compare-and-swap on the stored hash: a concurrent reset or change makes the
		// password the caller proved stale, and it must not be overwritten.
		var swapped = await this._UserService.UpgradePasswordHashAsync(
			new UpgradePasswordHashArgs(
				args.UserId,
				user.Password,
				PasswordUtils.HashPassword(args.NewPassword)
			),
			cancellationToken
		);
		if (!swapped) {
			return new ChangeOwnPasswordResult.CurrentPasswordIncorrect();
		}

		var revoked = await this._SessionService.RevokeOtherRegularSessionsForUserAsync(
			args.UserId,
			args.CurrentSessionId,
			cancellationToken
		);

		await transaction.CommitAsync(cancellationToken);

		return new ChangeOwnPasswordResult.Success(revoked, user.Email);
	}
}
