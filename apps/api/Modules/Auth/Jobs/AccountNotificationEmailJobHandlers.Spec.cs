using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Messaging.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Jobs;

public sealed class AccountNotificationEmailJobHandlersSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AccountNotificationEmailJobHandlersSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldSendThePasswordResetNoticeToTheUser() {
		var (userId, email) = await this._SeedUserAsync();
		var sender = new RecordingSender();

		var outcome = await this._Run(
			sender, AuthEmailJobs.PasswordResetNotificationV1.JobType, userId
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Requests.Should().ContainSingle().Which.Should().BeEquivalentTo(
			EmailTemplates.PasswordResetNotification(email)
		);
	}

	[Fact]
	public async Task ItShouldSendThePasswordChangedNoticeToTheUser() {
		var (userId, email) = await this._SeedUserAsync();
		var sender = new RecordingSender();

		var outcome = await this._Run(
			sender, AuthEmailJobs.PasswordChangedNotificationV1.JobType, userId
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Requests.Should().ContainSingle().Which.Should().BeEquivalentTo(
			EmailTemplates.PasswordChanged(email)
		);
		sender.Requests[0].Subject.Should().Contain("password was changed").And.Contain("mot de passe a été modifié");
	}

	[Fact]
	public async Task ItShouldSendTheEmailVerifiedNoticeToTheUser() {
		var (userId, email) = await this._SeedUserAsync();
		var sender = new RecordingSender();

		var outcome = await this._Run(
			sender, AuthEmailJobs.EmailVerifiedNotificationV1.JobType, userId
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Requests.Should().ContainSingle().Which.Should().BeEquivalentTo(
			EmailTemplates.EmailVerifiedNotification(email)
		);
	}

	[Fact]
	public async Task ItShouldSendNothingWhenTheUserIsGone() {
		var sender = new RecordingSender();

		var outcome = await this._Run(
			sender, AuthEmailJobs.PasswordChangedNotificationV1.JobType, Guid.NewGuid()
		);

		outcome.Should().BeOfType<JobOutcome.Cancelled>();
		sender.Requests.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldSendOnlyOnceWhenTheSameJobRunsAgain() {
		var (userId, _) = await this._SeedUserAsync();
		var sender = new RecordingSender();
		var jobId = Guid.CreateVersion7();

		_ = await this._Run(
			sender, AuthEmailJobs.PasswordChangedNotificationV1.JobType, userId, jobId
		);
		_ = await this._Run(
			sender, AuthEmailJobs.PasswordChangedNotificationV1.JobType, userId, jobId
		);

		sender.Requests.Should().HaveCount(1);
	}

	[Fact]
	public async Task ItShouldNotBlockWritesToTheUserWhileTheNoticeIsBeingSent() {
		var (userId, _) = await this._SeedUserAsync();
		var sender = new RecordingSender { Barrier = new TaskCompletionSource(), Reached = new TaskCompletionSource() };

		var sending = this._Run(sender, AuthEmailJobs.PasswordChangedNotificationV1.JobType, userId);
		await sender.Reached.Task.WaitAsync(TimeSpan.FromSeconds(10));

		// The provider call is in flight: a sign-in style write on the user must not wait for it.
		await using (var other = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var write = other.User.Where(u => u.Id == userId)
				.ExecuteUpdateAsync(s => s.SetProperty(u => u.LastName, "Updated"));
			(await write.WaitAsync(TimeSpan.FromSeconds(5))).Should().Be(1);
		}

		sender.Barrier.SetResult();
		(await sending).Should().BeOfType<JobOutcome.Success>();
	}

	private async Task<JobOutcome> _Run(
		RecordingSender sender,
		string jobType,
		Guid userId,
		Guid? jobId = null
	) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = AccountNotificationEmailJobHandlersSpec._CreateHandler(db, sender, jobType);
		handler.JobType.Should().Be(jobType);
		return await handler.HandleAsync(
			new JobContext {
				JobId = jobId ?? Guid.CreateVersion7(),
				JobType = jobType,
				Payload = JobJson.Serialize(new AccountNotificationEmailPayload { UserId = userId }),
				Attempts = 0,
				MaxAttempts = 5
			},
			CancellationToken.None
		);
	}

	private static IJobHandler _CreateHandler(AppDbContext db, RecordingSender sender, string jobType) {
		var emailService = new EmailService(sender);
		var authEmails = new AuthEmailService();
		var logWriter = new EmailLogWriter(db);
		var metrics = new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);
		return jobType switch {
			"email.password-reset-notification.v1" =>
				new PasswordResetNotificationEmailJobHandler(db, emailService, authEmails, logWriter, metrics),
			"email.password-changed-notification.v1" =>
				new PasswordChangedNotificationEmailJobHandler(db, emailService, authEmails, logWriter, metrics),
			"email.email-verified-notification.v1" =>
				new EmailVerifiedNotificationEmailJobHandler(db, emailService, authEmails, logWriter, metrics),
			_ => throw new ArgumentOutOfRangeException(nameof(jobType))
		};
	}

	private async Task<(Guid UserId, string Email)> _SeedUserAsync() {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = new User {
			Email = $"account-notice-{Guid.NewGuid():N}@example.com",
			Password = "unused-password-hash",
			IsVerified = true
		};
		_ = db.User.Add(user);
		_ = await db.SaveChangesAsync();
		return (user.GetRequiredId(), user.Email);
	}

	private sealed class RecordingSender : IEmailSender {
		public List<EmailRequest> Requests { get; } = [];
		public TaskCompletionSource? Barrier { get; init; }
		public TaskCompletionSource? Reached { get; init; }

		public async Task<EmailSendReceipt> SendAsync(
			EmailRequest request,
			string? idempotencyKey = null,
			CancellationToken cancellationToken = default
		) {
			this.Reached?.TrySetResult();
			if (this.Barrier is not null) {
				await this.Barrier.Task;
			}
			this.Requests.Add(request);
			return new EmailSendReceipt(Guid.NewGuid().ToString());
		}
	}
}
