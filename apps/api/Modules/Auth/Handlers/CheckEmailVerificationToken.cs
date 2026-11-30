using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Auth.Handlers;

public class CheckEmailVerificationTokenQuery
	: EncryptedIdTokenQuery {
}

public class CheckEmailVerificationTokenQueryValidator
	: EncryptedIdTokenQueryValidator<
		CheckEmailVerificationTokenQuery> {
}

public class CheckEmailVerificationTokenResult {
	public string Status { get; set; } = "success";
	public string? ResetPasswordUrl { get; set; }
}

public sealed class CheckEmailVerificationToken {
	public static async Task<
		Results<
			Ok<CheckEmailVerificationTokenResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] CheckEmailVerificationTokenQuery query,
		[FromServices] IUserService userService,
		[FromServices] IAuthEmailService emailService,
		[FromServices] ILogger<CheckEmailVerificationToken> logger,
		CancellationToken cancellationToken
	) {
		string email;
		try {
			// Decrypt the ID to get email
			email = CryptoUtils.DecryptString(query.Id).ToLowerInvariant();
		} catch {
			return CheckEmailVerificationToken._InvalidTokenProblem();
		}

		// Query user by email verification token
		var user = await userService.GetUserByEmailVerificationTokenAsync(query.Token, cancellationToken);

		// check the token exists and is for the given email
		if (user is null
			|| !string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)) {
			return CheckEmailVerificationToken._InvalidTokenProblem();
		}

		var shouldResetPassword = !user.IsVerified;

		// Check if token is expired
		if (user.EmailVerifyTokenExpiresAt.HasValue
			&& DateTime.UtcNow > user.EmailVerifyTokenExpiresAt.Value
		) {
			return TypedProblems.BadRequest(
				"This email verification link has expired",
				ResponseKeys.EmailVerificationTokenExpired
			);
		}

		var passwordResetToken = shouldResetPassword
			? CheckEmailVerificationToken._IssuePasswordResetToken(user)
			: null;

		user.IsVerified = true;
		user.Status = UserStatus.Active;
		user.EmailVerifyToken = null;
		user.EmailVerifyTokenExpiresAt = null;

		await userService.UpdateUserAsync(user, cancellationToken);

		// Create reset password link
		var resetPasswordUrl = passwordResetToken is null
			? null
			: AuthUtils.CreateResetPasswordUrl(passwordResetToken, user.Email);

		// Best-effort notification: non-request-scoped and errors are logged only.
		_ = Task.Run(
			async () => {
				try {
					await emailService.SendEmailVerifiedNotificationAsync(user.Email);
				} catch (Exception ex) {
					if (logger.IsEnabled(LogLevel.Error)) {
						logger.LogError(
							ex,
							"Error sending email verification success email to {Email}",
							user.Email
						);
					}
				}
			},
			CancellationToken.None
		);

		return TypedResults.Ok(new CheckEmailVerificationTokenResult {
			Status = "success",
			ResetPasswordUrl = resetPasswordUrl
		});
	}

	private static AppBadRequestHttpResult _InvalidTokenProblem() {
		return TypedProblems.BadRequest(
			"Invalid or expired email verification token",
			ResponseKeys.InvalidEmailVerificationToken
		);
	}

	// Generates the password reset token and stores it on the user (not yet saved).
	private static string _IssuePasswordResetToken(User user) {
		var env = AppEnvironment.Instance;
		var token = CryptoUtils.RandomString(env.PASSWORD_RESET_TOKEN_LENGTH);
		user.PasswordResetToken = token;
		user.PasswordResetTokenExpiresAt = DateTime.UtcNow.AddDays(
			env.PASSWORD_RESET_TOKEN_VALIDITY_DURATION
		);
		return token;
	}
}
