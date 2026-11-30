namespace PublyApp.Api.Infrastructure.Messaging.Email;

public interface IEmailService {
	Task<EmailSendReceipt> SendAsync(
		EmailRequest request,
		string? idempotencyKey = null,
		CancellationToken cancellationToken = default
	);
}

/// <summary>
/// The one send path every transactional email goes through (ports-and-adapters rule):
/// it holds the single <see cref="IEmailSender"/> port and forwards the provider failure
/// contract unchanged. The domain services (<see cref="IAuthEmailService"/>,
/// <see cref="IStaffEmailService"/>, <see cref="ITenantEmailService"/>) render their
/// templates and send through <see cref="SendAsync"/>; the email job handlers freeze the
/// envelope and send it here with the job-stable idempotency key.
/// </summary>
public class EmailService : IEmailService {
	private readonly IEmailSender _EmailSender;

	public EmailService(
		IEmailSender emailSender
	) {
		this._EmailSender = emailSender;
	}

	// The only send path: a prepared envelope plus the optional provider idempotency key.
	public Task<EmailSendReceipt> SendAsync(
		EmailRequest request,
		string? idempotencyKey = null,
		CancellationToken cancellationToken = default
	) {
		return this._EmailSender.SendAsync(request, idempotencyKey, cancellationToken);
	}
}
