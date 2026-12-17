using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Auth.Utils;

namespace PublyApp.Api.Infrastructure.Messaging.Email;

public interface IAuthEmailService {
	EmailRequest RenderEmailVerification(string email, string token, bool isWelcome);
	EmailRequest RenderPasswordReset(string email, string token);
	Task<EmailSendReceipt> SendEmailVerifiedNotificationAsync(string email);
	Task<EmailSendReceipt> SendPasswordResetNotificationEmailAsync(string email);
	Task<EmailSendReceipt> SendPasswordChangedNotificationEmailAsync(string email);
}

/// <summary>
/// Account-lifecycle emails: email verification and password reset.
/// </summary>
public class AuthEmailService : IAuthEmailService {
	private readonly IEmailService _EmailService;

	private static string _CreateHtmlLink(string url, string text) {
		string linkStyle = "text-decoration: underline; color: #007bff;";
		return $"<a href=\"{url}\" style=\"{linkStyle}\">{text}</a>";
	}

	public AuthEmailService(
		IEmailService emailService
	) {
		this._EmailService = emailService;
	}

	public EmailRequest RenderEmailVerification(string email, string token, bool isWelcome) {
		return isWelcome
			? EmailTemplates.EmailVerificationWelcome(email, token)
			: EmailTemplates.EmailVerificationRequest(email, token);
	}

	public EmailRequest RenderPasswordReset(string email, string token) {
		return EmailTemplates.PasswordReset(email, token);
	}

	// used when a user's email is verified following the verification process
	public Task<EmailSendReceipt> SendEmailVerifiedNotificationAsync(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = AuthEmailService._CreateHtmlLink(AuthUtils.GetFrontendLoginPageUrl(), "logging in");
		return this._EmailService.SendAsync(new EmailRequest {
			To = email,
			From = $"{env.DEFAULT_EMAIL_SENDER_NAME} <{env.DEFAULT_EMAIL_SENDER_EMAIL}>",
			Subject = $"Your email has been verified",
			HtmlBody = $"""
				Your email has been successfully verified.
				<br />
				You can continue to use {env.APP_NAME} by {loginLink}
				"""
		});
	}

	// used when a signed-in user changed their own password
	public Task<EmailSendReceipt> SendPasswordChangedNotificationEmailAsync(string email) {
		return this._EmailService.SendAsync(EmailTemplates.PasswordChanged(email));
	}

	// used when a user's password is reset following the reset process
	public Task<EmailSendReceipt> SendPasswordResetNotificationEmailAsync(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = AuthEmailService._CreateHtmlLink(AuthUtils.GetFrontendLoginPageUrl(), "logging in");
		return this._EmailService.SendAsync(new EmailRequest {
			To = email,
			From = $"{env.DEFAULT_EMAIL_SENDER_NAME} <{env.DEFAULT_EMAIL_SENDER_EMAIL}>",
			Subject = $"Your password has been reset",
			HtmlBody = $"""
				Your password has been successfully reset.
				<br />
				You can continue to use {env.APP_NAME} by {loginLink}
			"""
		});
	}
}
