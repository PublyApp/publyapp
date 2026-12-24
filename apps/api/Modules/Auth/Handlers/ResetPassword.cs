using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Auth.Services;

namespace PublyApp.Api.Modules.Auth.Handlers;

public class ResetPasswordBody {
	public required JsonElement Id { get; set; }
	public required JsonElement Token { get; set; }
	public required JsonElement NewPassword { get; set; }
	public required JsonElement ConfirmPassword { get; set; }

	public string GetId() {
		return this.Id.GetValueAsString();
	}

	public string GetToken() {
		return this.Token.GetValueAsString();
	}

	public string GetNewPassword() {
		return this.NewPassword.GetValueAsString();
	}

	public string GetConfirmPassword() {
		return this.ConfirmPassword.GetValueAsString();
	}
}

public class ResetPasswordBodyValidator
	: AbstractValidator<ResetPasswordBody> {
	public ResetPasswordBodyValidator() {
		this.RuleFor(x => x.Id)
			.MustBeRequiredEncryptedId();

		this.RuleFor(x => x.Token)
			.MustBeRequiredString("Token");

		this.RuleFor(x => x.NewPassword)
			.MustBeRequiredPassword();

		this.RuleFor(x => x.ConfirmPassword)
			.MustBeRequiredString("Confirm password");

		// Cross-field: passwords must match
		this.RuleFor(x => x)
			.Must(body => {
				if (
					body.NewPassword.ValueKind
						== JsonValueKind.String
					&& body.ConfirmPassword.ValueKind
						== JsonValueKind.String
				) {
					return body.GetNewPassword()
						== body.GetConfirmPassword();
				}
				return true;
			})
			.WithMessage("Passwords are not the same")
			.WithName("ConfirmPassword");
	}
}

public class ResetPasswordResult {
	public string Status { get; set; } = "success";
}

public sealed class ResetPassword {
	public static async Task<
		Results<
			Ok<ResetPasswordResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[FromBody] ResetPasswordBody body,
		[FromServices] IPasswordResetService passwordResetService,
		[FromServices] IAuthEmailService emailService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<ResetPassword> logger,
		CancellationToken cancellationToken
	) {
		// Get validated string values
		string id = body.GetId();
		string token = body.GetToken();
		string newPassword = body.GetNewPassword();

		// Decrypt the ID to get email
		string email;
		try {
			email = CryptoUtils.DecryptString(id);
		} catch {
			return TypedProblems.BadRequest(
				"Invalid or expired password reset token",
				ResponseKeys.InvalidPasswordResetToken
			);
		}

		var result = await passwordResetService.ResetAsync(
			new ResetPasswordArgs(email, token, newPassword),
			cancellationToken
		);

		if (result is not PasswordResetOutcome.Success success) {
			return TypedProblems.BadRequest(
				"Invalid or expired password reset token",
				ResponseKeys.InvalidPasswordResetToken
			);
		}

		// The reset is anonymous: the token proves the identity, so the user
		// themself is the actor and the target, exactly as the signed-in change.
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: success.UserId,
				Action: AccountAuditActions.Account.Password.Changed,
				TargetId: success.UserId,
				Details: new {
					RevokedSessionCount = success.RevokedSessionCount
				}
			),
			cancellationToken
		);

		// Best-effort notification: best-effort and non-request-scoped to avoid
		// cancellations caused by request completion.
		_ = Task.Run(
			async () => {
				try {
					await emailService.SendPasswordResetNotificationEmailAsync(success.Email);
				} catch (Exception ex) {
					if (logger.IsEnabled(LogLevel.Error)) {
						logger.LogError(
							ex,
							"Error sending password reset notification email to {Email}",
							success.Email
						);
					}
				}
			},
			CancellationToken.None
		);

		return TypedResults.Ok(new ResetPasswordResult {
			Status = "success"
		});
	}
}
