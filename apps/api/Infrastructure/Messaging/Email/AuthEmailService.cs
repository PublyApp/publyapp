namespace PublyApp.Api.Infrastructure.Messaging.Email;

public interface IAuthEmailService {
	EmailRequest RenderEmailVerification(string email, string token, bool isWelcome);
	EmailRequest RenderPasswordReset(string email, string token);
	EmailRequest RenderEmailVerifiedNotification(string email);
	EmailRequest RenderPasswordResetNotification(string email);
	EmailRequest RenderPasswordChangedNotification(string email);
}

/// <summary>
/// Account-lifecycle emails: email verification and password reset.
/// </summary>
public class AuthEmailService : IAuthEmailService {
	public EmailRequest RenderEmailVerification(string email, string token, bool isWelcome) {
		return isWelcome
			? EmailTemplates.EmailVerificationWelcome(email, token)
			: EmailTemplates.EmailVerificationRequest(email, token);
	}

	public EmailRequest RenderPasswordReset(string email, string token) {
		return EmailTemplates.PasswordReset(email, token);
	}

	public EmailRequest RenderEmailVerifiedNotification(string email) {
		return EmailTemplates.EmailVerifiedNotification(email);
	}

	public EmailRequest RenderPasswordResetNotification(string email) {
		return EmailTemplates.PasswordResetNotification(email);
	}

	public EmailRequest RenderPasswordChangedNotification(string email) {
		return EmailTemplates.PasswordChanged(email);
	}
}
