using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.Account.Services;
using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

public class ChangeOwnPasswordBody {
	public required JsonElement CurrentPassword { get; init; }
	public required JsonElement NewPassword { get; init; }

	public string GetCurrentPassword() {
		return this.CurrentPassword.GetValueAsString();
	}

	public string GetNewPassword() {
		return this.NewPassword.GetValueAsString();
	}
}

public class ChangeOwnPasswordBodyValidator
	: AbstractValidator<ChangeOwnPasswordBody> {
	public ChangeOwnPasswordBodyValidator() {
		// No strength rule on the current password: it only has to match what is stored.
		this.RuleFor(x => x.CurrentPassword)
			.MustBeRequiredString("Current password");

		this.RuleFor(x => x.NewPassword)
			.MustBeRequiredPassword();
	}
}

public sealed class ChangeOwnPasswordForTenant {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppForbiddenHttpResult,
		AppNotFoundHttpResult,
		AppValidationProblemHttpResult
	>> Handle(
		[FromBody] ChangeOwnPasswordBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAccountPasswordService accountPasswordService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IAuthEmailService emailService,
		[FromServices] ILogger<ChangeOwnPasswordForTenant> logger,
		CancellationToken cancellationToken
	) {
		if (authContext.UserId is not Guid userId
			|| authContext.Session?.Id is not Guid sessionId) {
			throw new InvalidOperationException(
				"ChangeOwnPasswordForTenant must run behind SessionAuthFilter."
			);
		}

		// A staff member impersonating the user must not be able to lock the real
		// owner out: the credential is the owner's alone.
		if (authContext.Session.IsImpersonation) {
			return TypedProblems.Forbidden(
				"The password cannot be changed during an impersonation session",
				ResponseKeys.PasswordChangeImpersonationRefused
			);
		}

		var result = await accountPasswordService.ChangeOwnPasswordAsync(
			new ChangeOwnPasswordArgs(
				UserId: userId,
				CurrentSessionId: sessionId,
				CurrentPassword: body.GetCurrentPassword(),
				NewPassword: body.GetNewPassword()
			),
			cancellationToken
		);

		switch (result) {
			case ChangeOwnPasswordResult.Success success:
				await auditLogService.LogAsync(
					new CreateAuditLogArgs(
						UserId: userId,
						Action: AccountAuditActions.Account.Password.Changed,
						TargetId: userId,
						Details: new {
							RevokedSessionCount = success.RevokedSessionCount
						}
					),
					cancellationToken
				);
				ChangeOwnPasswordForTenant._NotifyBestEffort(
					emailService,
					logger,
					success.Email
				);
				return TypedResults.Ok(
					ApiResponse.Create(
						"Password changed",
						ResponseKeys.PasswordChanged
					)
				);
			case ChangeOwnPasswordResult.UserNotFound:
				return TypedProblems.NotFound("User not found", ResponseKeys.NotFound);
			case ChangeOwnPasswordResult.CurrentPasswordIncorrect:
				return ChangeOwnPasswordForTenant._FieldProblem(
					"CurrentPassword",
					"The current password is incorrect",
					ResponseKeys.CurrentPasswordIncorrect
				);
			case ChangeOwnPasswordResult.NewPasswordSameAsCurrent:
				return ChangeOwnPasswordForTenant._FieldProblem(
					"NewPassword",
					"The new password must be different from the current password",
					ResponseKeys.NewPasswordSameAsCurrent
				);
			default:
				throw new InvalidOperationException(
					$"Unhandled ChangeOwnPasswordResult: {result.GetType().Name}"
				);
		}
	}

	// Best effort and not request-scoped, like the reset flow: a mail failure is
	// logged and never fails a change that is already committed.
	private static void _NotifyBestEffort(
		IAuthEmailService emailService,
		ILogger<ChangeOwnPasswordForTenant> logger,
		string email
	) {
		_ = Task.Run(
			async () => {
				try {
					await emailService.SendPasswordChangedNotificationEmailAsync(email);
				} catch (Exception ex) {
					if (logger.IsEnabled(LogLevel.Error)) {
						logger.LogError(
							ex,
							"Error sending password changed notification email to {Email}",
							email
						);
					}
				}
			},
			CancellationToken.None
		);
	}

	private static AppValidationProblemHttpResult _FieldProblem(
		string field,
		string message,
		TranslationKey key
	) {
		return TypedProblems.ValidationProblem(
			message,
			key,
			new Dictionary<string, string[]> { { field, [message] } }
		);
	}
}
