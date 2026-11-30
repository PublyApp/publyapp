namespace PublyApp.Api.Infrastructure.Messaging.Email;

public interface ITenantEmailService {
	EmailRequest RenderTenantInvitation(string email, string tenantName, string token);
	Task<EmailSendReceipt> SendTenantInvitationEmailAsync(
		string email,
		string tenantName,
		string token
	);
}

/// <summary>
/// Emails sent on behalf of a tenant: invitations to join it.
/// </summary>
public class TenantEmailService : ITenantEmailService {
	private readonly IEmailService _EmailService;

	public TenantEmailService(
		IEmailService emailService
	) {
		this._EmailService = emailService;
	}

	public EmailRequest RenderTenantInvitation(string email, string tenantName, string token) {
		return EmailTemplates.TenantInvitation(email, tenantName, token);
	}

	// used when a user is invited to join a tenant
	public Task<EmailSendReceipt> SendTenantInvitationEmailAsync(
		string email,
		string tenantName,
		string token
	) {
		return this._EmailService.SendAsync(EmailTemplates.TenantInvitation(email, tenantName, token));
	}
}
