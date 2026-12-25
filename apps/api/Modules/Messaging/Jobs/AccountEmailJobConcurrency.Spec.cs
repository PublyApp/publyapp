using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Messaging.Entities;
using PublyApp.Api.Modules.Messaging.Services;
using PublyApp.Api.Modules.Roles.Jobs;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Messaging.Jobs;

// What may happen to a user, and to the job itself, while an account e-mail is with the
// provider. The sender is held at a gate, so every overlap is exact.
public sealed class AccountEmailJobConcurrencySpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AccountEmailJobConcurrencySpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	[InlineData("email.password-reset-notification.v1")]
	[InlineData("email.password-changed-notification.v1")]
	[InlineData("email.email-verified-notification.v1")]
	public async Task ItShouldLetAWriteOnTheUserFinishWhileTheMailIsBeingSent(string jobType) {
		var userId = await this._SeedUserAsync();
		var sender = new GatedSender();
		var sending = this._RunAsync(sender, jobType, userId, Guid.CreateVersion7());

		try {
			await sender.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));
			(await this._WriteUserAsync($"UPDATE users SET updated_at = now() WHERE id = {userId}"))
				.Should().Be(1);
			sending.IsCompleted.Should().BeFalse("the mail must still be with the provider");
		} finally {
			sender.Gate.TrySetResult();
			await sending;
		}

		(await sending).Should().BeOfType<JobOutcome.Success>();
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	public async Task ItShouldRecordOneSendWhenTheUserBecomesIneligibleDuringTheSend(string jobType) {
		var userId = await this._SeedUserAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new GatedSender();
		var sending = this._RunAsync(sender, jobType, userId, jobId);

		try {
			await sender.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));
			await this._MakeIneligibleAsync(userId);
		} finally {
			sender.Gate.TrySetResult();
			await sending;
		}

		(await sending).Should().BeOfType<JobOutcome.Success>();
		(await this._RunAsync(sender, jobType, userId, jobId)).Should().BeOfType<JobOutcome.Success>();

		sender.Keys.Should().Equal(jobId.ToString("N"));
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		(await db.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId))
			.Outcome.Should().Be(EmailLogOutcome.Submitted);
		// The send must not write back the user it read before the change.
		var user = await db.User.AsNoTracking().SingleAsync(u => u.Id == userId);
		user.PasswordResetToken.Should().BeNull();
		user.EmailVerifyToken.Should().BeNull();
		user.Status.Should().Be(UserStatus.Suspended);
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	public async Task ItShouldSendOnceWhenTheProviderFailsThenAccepts(string jobType) {
		var userId = await this._SeedUserAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new GatedSender { Fails = true };
		sender.Gate.SetResult();

		(await this._RunAsync(sender, jobType, userId, jobId)).Should().BeOfType<JobOutcome.Retry>();
		sender.Fails = false;
		(await this._RunAsync(sender, jobType, userId, jobId, attempts: 1))
			.Should().BeOfType<JobOutcome.Success>();

		sender.Keys.Should().Equal(jobId.ToString("N"));
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await db.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.Submitted);
		log.Attempts.Should().Be(2);
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	public async Task ItShouldNotRetryTheSendWhenTheUserBecameIneligibleDuringAFailedOne(string jobType) {
		var userId = await this._SeedUserAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new GatedSender { Fails = true };
		var sending = this._RunAsync(sender, jobType, userId, jobId);

		try {
			await sender.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));
			await this._MakeIneligibleAsync(userId);
		} finally {
			sender.Gate.TrySetResult();
			await sending;
		}

		(await sending).Should().BeOfType<JobOutcome.Retry>();
		sender.Fails = false;
		(await this._RunAsync(sender, jobType, userId, jobId, attempts: 1))
			.Should().BeOfType<JobOutcome.Cancelled>();

		sender.Keys.Should().BeEmpty();
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		(await db.EmailPreparedSend.AsNoTracking().AnyAsync(p => p.JobId == jobId)).Should().BeFalse();
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	[InlineData("email.password-changed-notification.v1")]
	public async Task ItShouldMakeASecondWorkerWaitWhenItRetriesTheSameJob(string jobType) {
		// A retry finds its prepared envelope already committed, so inserting that row no
		// longer holds a second worker back: only the job lock does.
		var userId = await this._SeedUserAsync();
		var jobId = Guid.CreateVersion7();
		var failing = new GatedSender { Fails = true };
		failing.Gate.SetResult();
		(await this._RunAsync(failing, jobType, userId, jobId)).Should().BeOfType<JobOutcome.Retry>();

		var first = new GatedSender();
		var second = new GatedSender();
		second.Gate.SetResult();
		var sending = this._RunAsync(first, jobType, userId, jobId, attempts: 1);

		try {
			await first.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));
			var overlap = async () => await this._RunAsync(
				second, jobType, userId, jobId, attempts: 1, lockTimeout: "250ms"
			);
			(await overlap.Should().ThrowAsync<PostgresException>())
				.Which.SqlState.Should().Be(PostgresErrorCodes.LockNotAvailable);
		} finally {
			first.Gate.TrySetResult();
			await sending;
		}

		(await sending).Should().BeOfType<JobOutcome.Success>();
		(await this._RunAsync(second, jobType, userId, jobId, attempts: 1))
			.Should().BeOfType<JobOutcome.Success>();
		first.Keys.Should().HaveCount(1);
		second.Keys.Should().BeEmpty();
	}

	[Theory]
	[InlineData("email.password-reset.v1")]
	[InlineData("email.verify.v1")]
	[InlineData("email.staff-joined-notification.v1")]
	public async Task ItShouldRecheckTheUserWhenAWaitingWorkerGetsTheJob(string jobType) {
		var userId = await this._SeedUserAsync();
		var jobId = Guid.CreateVersion7();
		var first = new GatedSender { Fails = true };
		var second = new GatedSender();
		second.Gate.SetResult();
		// The envelope of an earlier attempt is stored, so only the job lock makes a worker wait.
		var earlier = new GatedSender { Fails = true };
		earlier.Gate.SetResult();
		(await this._RunAsync(earlier, jobType, userId, jobId)).Should().BeOfType<JobOutcome.Retry>();

		var sending = this._RunAsync(first, jobType, userId, jobId, attempts: 1);
		Task<JobOutcome>? waiting = null;
		try {
			await first.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));
			waiting = this._RunAsync(second, jobType, userId, jobId, attempts: 1);
			await this._WaitForAWaitingWorkerAsync();
			await this._MakeIneligibleAsync(userId);
		} finally {
			first.Gate.TrySetResult();
			await sending;
			if (waiting is not null) {
				await waiting;
			}
		}

		(await sending).Should().BeOfType<JobOutcome.Retry>();
		(await waiting).Should().BeOfType<JobOutcome.Cancelled>();
		second.Keys.Should().BeEmpty("the check must come after the wait, not before");
	}

	private async Task _WaitForAWaitingWorkerAsync() {
		using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		while (!await db.Database.SqlQuery<bool>(
			$"""
			SELECT EXISTS (
				SELECT 1 FROM pg_locks l JOIN pg_database d ON d.oid = l.database
				WHERE l.locktype = 'advisory' AND NOT l.granted AND d.datname = current_database()
			) AS "Value"
			"""
		).SingleAsync(timeout.Token)) {
			await Task.Delay(25, timeout.Token);
		}
	}

	private async Task<JobOutcome> _RunAsync(
		GatedSender sender,
		string jobType,
		Guid userId,
		Guid jobId,
		int attempts = 0,
		string? lockTimeout = null
	) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		if (lockTimeout is not null) {
			await db.Database.OpenConnectionAsync();
			await db.Database.ExecuteSqlAsync($"SELECT set_config('lock_timeout', {lockTimeout}, false)");
		}

		return await AccountEmailJobConcurrencySpec._CreateHandler(db, sender, jobType).HandleAsync(
			new JobContext {
				JobId = jobId,
				JobType = jobType,
				Payload = $"{{\"userId\":\"{userId}\"}}",
				Attempts = attempts,
				MaxAttempts = 10
			},
			CancellationToken.None
		);
	}

	private static IJobHandler _CreateHandler(AppDbContext db, IEmailSender sender, string jobType) {
		var mail = new EmailService(sender);
		var auth = new AuthEmailService();
		var log = new EmailLogWriter(db);
		var metrics = new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);
		IJobHandler[] handlers = [
			new PasswordResetEmailJobHandler(db, mail, auth, log, metrics),
			new EmailVerificationEmailJobHandler(db, mail, auth, log, metrics),
			new StaffJoinedNotificationEmailJobHandler(db, mail, new StaffEmailService(mail), log, metrics),
			new PasswordResetNotificationEmailJobHandler(db, mail, auth, log, metrics),
			new PasswordChangedNotificationEmailJobHandler(db, mail, auth, log, metrics),
			new EmailVerifiedNotificationEmailJobHandler(db, mail, auth, log, metrics)
		];
		return handlers.Single(handler => handler.JobType == jobType);
	}

	private async Task<Guid> _SeedUserAsync() {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = new User {
			Email = $"account-mail-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = false,
			Status = UserStatus.Active,
			PasswordResetToken = $"rt-{Guid.NewGuid():N}",
			PasswordResetTokenExpiresAt = DateTime.UtcNow.AddHours(1),
			EmailVerifyToken = $"vt-{Guid.NewGuid():N}",
			EmailVerifyTokenExpiresAt = DateTime.UtcNow.AddHours(1)
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private async Task _MakeIneligibleAsync(Guid userId) {
		(await this._WriteUserAsync(
			$"""
			UPDATE users
			SET password_reset_token = NULL, email_verify_token = NULL,
				status = {(int)UserStatus.Suspended}, updated_at = now()
			WHERE id = {userId}
			"""
		)).Should().Be(1);
	}

	// The timeout turns a held row lock into an immediate, named failure.
	private async Task<int> _WriteUserAsync(FormattableString sql) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		await using var transaction = await db.Database.BeginTransactionAsync();
		await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '2s'");
		var written = await db.Database.ExecuteSqlAsync(sql);
		await transaction.CommitAsync();
		return written;
	}

	private sealed class GatedSender : IEmailSender {
		public List<string?> Keys { get; } = [];
		public bool Fails { get; set; }
		public TaskCompletionSource Gate { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
		public TaskCompletionSource Reached { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

		public async Task<EmailSendReceipt> SendAsync(
			EmailRequest request,
			string? idempotencyKey = null,
			CancellationToken cancellationToken = default
		) {
			this.Reached.TrySetResult();
			await this.Gate.Task;
			if (this.Fails) {
				throw new EmailProviderTransientException("provider_rejected:503");
			}

			this.Keys.Add(idempotencyKey);
			return new EmailSendReceipt(Guid.NewGuid().ToString());
		}
	}
}
