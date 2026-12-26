using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Auth.Handlers;

public class PasswordLoginBody {
	public JsonElement Email { get; set; }
	public JsonElement Password { get; set; }

	public string GetPassword() {
		return this.Password.GetValueAsString();
	}

	public string GetEmail() {
		return this.Email.GetValueAsString();
	}
}

public class PasswordLoginBodyValidator
	: AbstractValidator<PasswordLoginBody> {
	public PasswordLoginBodyValidator() {
		this.RuleFor(x => x.Email)
			.MustBeRequiredEmail(isLookup: true);

		this.RuleFor(x => x.Password)
			.MustBeRequiredPassword();
	}
}

/// <summary>
/// The classified cause of a failed sign-in, stored in the audit event's
/// <c>details.reason</c>. One value per branch the handler already
/// distinguishes, so the dashboard's failed-sign-in series can be explained
/// without ever storing the password or the presented token.
/// </summary>
public static class SignInFailureReasons {
	public const string UnknownAccount = "unknown_account";
	public const string WrongPassword = "wrong_password";
	public const string Suspended = "suspended";
	public const string NotVerified = "not_verified";
}

public class PasswordLoginResult {
	public Guid UserId { get; set; }
	public string SessionToken { get; set; } = string.Empty;
	public DateTime SessionExpiresAt { get; set; }
	public double SessionExpiresInMs { get; set; }
}

public sealed class PasswordLogin {
	// A fixed, valid PBKDF2 hash that belongs to no account. The
	// unknown-account branch verifies the presented password against it and
	// discards the result, so that branch spends the same PBKDF2 work as the
	// wrong-password branch: response time cannot reveal whether the email
	// is registered. Computed once, never stored.
	private static readonly string _DummyPasswordHash =
		PasswordUtils.HashPassword("not-a-real-account-password");

	public static async Task<Results<
		Ok<PasswordLoginResult>,
		AppBadRequestHttpResult
	>> Handle(
		[FromBody] PasswordLoginBody body,
		[FromServices] IUserService userService,
		[FromServices] ISessionService sessionService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		// Get validated string values
		string email = body.GetEmail();
		string password = body.GetPassword();

		var user = await userService.GetUserByEmailAsync(email, cancellationToken);

		if (user is null) {
			// Same PBKDF2 cost as the wrong-password branch below, so the
			// response time cannot tell an unknown account from a bad
			// password.
			_ = PasswordUtils.VerifyPassword(
				password,
				PasswordLogin._DummyPasswordHash
			);

			// No actor exists for an unknown email: the event keeps the
			// attempted email and the classified reason, never a credential.
			return await PasswordLogin._InvalidCredentialsAsync(
				auditLogService,
				userId: null,
				email,
				SignInFailureReasons.UnknownAccount,
				cancellationToken
			);
		}

		if (user.IsSuspended()) {
			await PasswordLogin._LogFailureAsync(
				auditLogService,
				user.Id,
				email,
				SignInFailureReasons.Suspended,
				cancellationToken
			);
			return TypedProblems.BadRequest(
				"User is suspended",
				ResponseKeys.UserSuspended
			);
		}

		if (!user.IsVerified) {
			await PasswordLogin._LogFailureAsync(
				auditLogService,
				user.Id,
				email,
				SignInFailureReasons.NotVerified,
				cancellationToken
			);
			return TypedProblems.BadRequest(
				"User is not verified",
				ResponseKeys.UserNotVerified
			);
		}

		// Verify the password
		var verification = PasswordUtils.VerifyPassword(password, user.Password);
		if (!verification.Matches) {
			return await PasswordLogin._InvalidCredentialsAsync(
				auditLogService,
				user.Id,
				email,
				SignInFailureReasons.WrongPassword,
				cancellationToken
			);
		}

		var session = await PasswordLogin._OpenSessionAsync(
			userService,
			sessionService,
			user,
			password,
			verification,
			cancellationToken
		);
		if (session is null) {
			return await PasswordLogin._InvalidCredentialsAsync(
				auditLogService,
				user.Id,
				email,
				SignInFailureReasons.WrongPassword,
				cancellationToken
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: user.GetRequiredId(),
				Action: AuthAuditActions.Auth.Login.Succeeded
			),
			cancellationToken
		);

		return TypedResults.Ok(new PasswordLoginResult {
			UserId = user.GetRequiredId(),
			SessionToken = session.Token,
			SessionExpiresAt = session.ExpiresAt,
			SessionExpiresInMs = (session.ExpiresAt - DateTime.UtcNow).TotalMilliseconds
		});
	}

	// The stored hash may have changed since it was read, so the session is only opened while
	// it is still the one just verified (an old-format or low-cost hash is upgraded in the same
	// guarded write). Null means refused. A lost guard is either a real reset or password change
	// (the password no longer matches the current hash: refused) or another correct login that
	// upgraded the same old hash first (the password still matches: one retry on the new hash).
	private static async Task<Session?> _OpenSessionAsync(
		IUserService userService,
		ISessionService sessionService,
		User user,
		string password,
		PasswordVerification verification,
		CancellationToken cancellationToken
	) {
		var session = await sessionService.CreateSessionForVerifiedPasswordAsync(
			new VerifiedPasswordSessionArgs(
				user.GetRequiredId(),
				user.Password,
				verification.NeedsRehash ? PasswordUtils.HashPassword(password) : null
			),
			cancellationToken
		);
		if (session is not null) {
			return session;
		}

		var current = await userService.GetFreshUserByIdAsync(user.GetRequiredId(), cancellationToken);
		if (current is null || current.IsDeleted || current.IsSuspended() || !current.IsVerified) {
			return null;
		}

		var recheck = PasswordUtils.VerifyPassword(password, current.Password);
		if (!recheck.Matches) {
			return null;
		}

		return await sessionService.CreateSessionForVerifiedPasswordAsync(
			new VerifiedPasswordSessionArgs(
				current.GetRequiredId(),
				current.Password,
				recheck.NeedsRehash ? PasswordUtils.HashPassword(password) : null
			),
			cancellationToken
		);
	}

	private static async Task<AppBadRequestHttpResult> _InvalidCredentialsAsync(
		IAuditLogService auditLogService,
		Guid? userId,
		string email,
		string reason,
		CancellationToken cancellationToken
	) {
		await PasswordLogin._LogFailureAsync(auditLogService, userId, email, reason, cancellationToken);
		return TypedProblems.BadRequest(
			"Invalid email or password",
			ResponseKeys.InvalidEmailOrPassword
		);
	}

	private static async Task _LogFailureAsync(
		IAuditLogService auditLogService,
		Guid? userId,
		string email,
		string reason,
		CancellationToken cancellationToken
	) {
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: userId,
				Action: AuthAuditActions.Auth.Login.Failed,
				// The presented email and the classified cause only. The
				// password never reaches this method.
				Details: new {
					Email = email,
					Reason = reason,
				}
			),
			cancellationToken
		);
	}
}
