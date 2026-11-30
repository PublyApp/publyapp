namespace PublyApp.Api.Infrastructure.Messaging.Email;

public interface IStaffEmailService {
	EmailRequest RenderStaffInvitation(string email, string token);
	EmailRequest RenderStaffJoinedNotification(string email);
	Task<EmailSendReceipt> SendStaffWelcomeEmailAsync(string email, string token);
	Task<EmailSendReceipt> SendJoinedStaffNotificationEmailAsync(string email);
	Task<EmailSendReceipt> SendInvitationToJoinStaffEmailAsync(string email, string token);
}

/// <summary>
/// Emails for the staff of the app: invitations, welcome and joined notifications.
/// </summary>
public class StaffEmailService : IStaffEmailService {
	private readonly IEmailService _EmailService;

	public StaffEmailService(
		IEmailService emailService
	) {
		this._EmailService = emailService;
	}

	public EmailRequest RenderStaffInvitation(string email, string token) {
		return EmailTemplates.StaffInvitation(email, token);
	}

	public EmailRequest RenderStaffJoinedNotification(string email) {
		return EmailTemplates.StaffJoinedNotification(email);
	}

	// used when a staff member is created and user is new, hence needs to verify email
	public Task<EmailSendReceipt> SendStaffWelcomeEmailAsync(string email, string token) {
		return this._EmailService.SendAsync(EmailTemplates.EmailVerificationWelcome(email, token));
	}

	// Used when a staff membership is added to an existing user, so verification is
	// unnecessary.
	public Task<EmailSendReceipt> SendJoinedStaffNotificationEmailAsync(string email) {
		return this._EmailService.SendAsync(EmailTemplates.StaffJoinedNotification(email));
	}

	// used when a user is invited to join the staff of our app
	public Task<EmailSendReceipt> SendInvitationToJoinStaffEmailAsync(
		string email,
		string token
	) {
		return this._EmailService.SendAsync(EmailTemplates.StaffInvitation(email, token));
	}
}
