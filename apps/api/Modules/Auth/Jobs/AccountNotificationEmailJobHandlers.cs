using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Modules.Messaging.Entities;
using PublyApp.Api.Modules.Messaging.Jobs;
using PublyApp.Api.Modules.Messaging.Services;

namespace PublyApp.Api.Modules.Auth.Jobs;

/// <summary>
/// Shared flow of the account-change notices: send to the user's current address, or
/// record a no-op when the user is gone. No row lock is held across the provider call:
/// there is no eligibility to serialize, and the job id (email_log, provider key)
/// prevents a double send. Scoped; the engine resolves it per job.
/// </summary>
public abstract class AccountNotificationEmailJobHandler
	: EmailJobHandlerBase<AccountNotificationEmailPayload> {
	protected AccountNotificationEmailJobHandler(
		AppDbContext db,
		IEmailService emailService,
		IEmailLogWriter logWriter,
		JobsMetrics metrics
	) : base(db, emailService, logWriter, metrics) {
	}

	protected abstract EmailRequest Render(string email);

	protected override async Task<EmailJobPreparation> PrepareAsync(
		AccountNotificationEmailPayload payload,
		CancellationToken cancellationToken
	) {
		var userQuery =
			from candidate in this.Db.User.AsNoTracking()
			where candidate.Id == payload.UserId && !candidate.IsDeleted
			select candidate;
		var user = await userQuery.FirstOrDefaultAsync(cancellationToken);

		if (user is null) {
			return new EmailJobPreparation.Ineligible(
				"user_not_found", string.Empty, null, payload.UserId
			);
		}

		return new EmailJobPreparation.Ready(
			this.Render(user.Email), user.Email, null, payload.UserId
		);
	}

	protected override async Task<EmailTerminalIdentity> ResolveTerminalIdentityAsync(
		AccountNotificationEmailPayload payload,
		CancellationToken cancellationToken
	) {
		var userQuery =
			from candidate in this.Db.User.AsNoTracking()
			where candidate.Id == payload.UserId
			select candidate;
		var user = await userQuery.FirstOrDefaultAsync(cancellationToken);

		return new EmailTerminalIdentity(user?.Email ?? "(unknown)", null, payload.UserId);
	}
}

/// <summary>Delivers <c>email.password-reset-notification.v1</c>.</summary>
public sealed class PasswordResetNotificationEmailJobHandler : AccountNotificationEmailJobHandler {
	private readonly IAuthEmailService _AuthEmails;

	public PasswordResetNotificationEmailJobHandler(
		AppDbContext db,
		IEmailService emailService,
		IAuthEmailService authEmails,
		IEmailLogWriter logWriter,
		JobsMetrics metrics
	) : base(db, emailService, logWriter, metrics) {
		this._AuthEmails = authEmails;
	}

	public override string JobType {
		get { return AuthEmailJobs.PasswordResetNotificationV1.JobType; }
	}

	protected override EmailKind Kind {
		get { return EmailKind.PasswordResetNotification; }
	}

	protected override EmailRequest Render(string email) {
		return this._AuthEmails.RenderPasswordResetNotification(email);
	}
}

/// <summary>Delivers <c>email.password-changed-notification.v1</c>.</summary>
public sealed class PasswordChangedNotificationEmailJobHandler : AccountNotificationEmailJobHandler {
	private readonly IAuthEmailService _AuthEmails;

	public PasswordChangedNotificationEmailJobHandler(
		AppDbContext db,
		IEmailService emailService,
		IAuthEmailService authEmails,
		IEmailLogWriter logWriter,
		JobsMetrics metrics
	) : base(db, emailService, logWriter, metrics) {
		this._AuthEmails = authEmails;
	}

	public override string JobType {
		get { return AuthEmailJobs.PasswordChangedNotificationV1.JobType; }
	}

	protected override EmailKind Kind {
		get { return EmailKind.PasswordChangedNotification; }
	}

	protected override EmailRequest Render(string email) {
		return this._AuthEmails.RenderPasswordChangedNotification(email);
	}
}

/// <summary>Delivers <c>email.email-verified-notification.v1</c>.</summary>
public sealed class EmailVerifiedNotificationEmailJobHandler : AccountNotificationEmailJobHandler {
	private readonly IAuthEmailService _AuthEmails;

	public EmailVerifiedNotificationEmailJobHandler(
		AppDbContext db,
		IEmailService emailService,
		IAuthEmailService authEmails,
		IEmailLogWriter logWriter,
		JobsMetrics metrics
	) : base(db, emailService, logWriter, metrics) {
		this._AuthEmails = authEmails;
	}

	public override string JobType {
		get { return AuthEmailJobs.EmailVerifiedNotificationV1.JobType; }
	}

	protected override EmailKind Kind {
		get { return EmailKind.EmailVerifiedNotification; }
	}

	protected override EmailRequest Render(string email) {
		return this._AuthEmails.RenderEmailVerifiedNotification(email);
	}
}
