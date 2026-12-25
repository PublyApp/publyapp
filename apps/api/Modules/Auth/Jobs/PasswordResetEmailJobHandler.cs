using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Modules.Messaging.Entities;
using PublyApp.Api.Modules.Messaging.Jobs;
using PublyApp.Api.Modules.Messaging.Services;

namespace PublyApp.Api.Modules.Auth.Jobs;

/// <summary>
/// Delivers <c>email.password-reset.v1</c> (design §5.4, #809). Token-validity is
/// auth-domain logic and is rechecked at send time: a token cleared or expired before that
/// read yields CancelledIneligible, no send. The user row is not locked, so a sign-in never
/// waits for the provider; a token replaced after the read still leaves in this mail, and
/// no longer works. Scoped; the engine resolves it per job.
/// </summary>
public sealed class PasswordResetEmailJobHandler
	: EmailJobHandlerBase<PasswordResetEmailPayload> {
	private readonly IAuthEmailService _AuthEmails;

	public PasswordResetEmailJobHandler(
		AppDbContext db,
		IEmailService emailService,
		IAuthEmailService authEmails,
		IEmailLogWriter logWriter,
		JobsMetrics metrics
	) : base(db, emailService, logWriter, metrics) {
		this._AuthEmails = authEmails;
	}

	public override string JobType {
		get { return AuthEmailJobs.PasswordResetV1.JobType; }
	}

	protected override EmailKind Kind {
		get { return EmailKind.PasswordReset; }
	}

	protected override async Task<EmailJobPreparation> PrepareAsync(
		PasswordResetEmailPayload payload,
		CancellationToken cancellationToken
	) {
		var userQuery =
			from candidate in this.Db.User
			where candidate.Id == payload.UserId && !candidate.IsDeleted
			select candidate;
		var user = await userQuery.FirstOrDefaultAsync(cancellationToken);

		if (user is null) {
			return new EmailJobPreparation.Ineligible(
				"user_not_found", string.Empty, null, payload.UserId
			);
		}

		if (user.PasswordResetToken is null
			|| user.PasswordResetTokenExpiresAt is not { } expiresAt
			|| expiresAt <= DateTime.UtcNow) {
			return new EmailJobPreparation.Ineligible(
				"reset_token_invalid", user.Email, null, payload.UserId
			);
		}

		var envelope = this._AuthEmails.RenderPasswordReset(
			user.Email, user.PasswordResetToken
		);

		return new EmailJobPreparation.Ready(envelope, user.Email, null, payload.UserId);
	}

	protected override async Task<EmailTerminalIdentity> ResolveTerminalIdentityAsync(
		PasswordResetEmailPayload payload,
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
