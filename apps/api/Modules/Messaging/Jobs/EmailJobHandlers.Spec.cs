using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using Moq;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Jobs;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Messaging.Entities;
using PublyApp.Api.Modules.Messaging.Services;
using PublyApp.Api.Modules.Roles.Jobs;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Messaging.Jobs;

// Handler-level specs use direct invocation with a controllable sender for deterministic
// barriers and failures. The processor-dispatch specs that need the production registry
// and per-job DI scope to prove enqueue -> claim -> handler -> terminal persistence end to
// end live in the sibling EmailJobHandlersDispatchSpec: they observe the DI-registered
// MemoryEmailAdapter, so each needs its own exclusive ApiFixture rather than the one shared
// across this class's methods.
public sealed class EmailJobHandlersSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public EmailJobHandlersSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldSubmitAndLogWhenStaffInvitationIsEligible() {
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = EmailJobHandlersSpec._StaffHandler(db, sender);
		var outcome = await handler.HandleAsync(
			EmailJobHandlersSpec._StaffContext(jobId, invitationId),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Sends.Should().HaveCount(1);
		sender.Sends[0].IdempotencyKey.Should().Be(jobId.ToString("N"));

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.Submitted);
		log.Kind.Should().Be(EmailKind.StaffInvitation);
		log.InvitationId.Should().Be(invitationId);
		log.ProviderMessageId.Should().NotBeNullOrEmpty();
		log.RequestSha256.Should().NotBeNullOrEmpty();

		// The send-once scratch is cleaned up at the terminal outcome.
		(await assertDb.EmailPreparedSend.AsNoTracking().AnyAsync(p => p.JobId == jobId))
			.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldSendThroughTheInjectedEmailServiceSeam() {
		// The handlers depend on IEmailService, so a decorator (consent, suppression,
		// retry) is honoured instead of being bypassed by a concrete EmailService.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();
		var envelope = new EmailRequest {
			To = "invitee@example.com",
			From = "from@example.com",
			Subject = "subject",
			HtmlBody = "<p>body</p>"
		};
		var staffEmails = new Mock<IStaffEmailService>();
		staffEmails
			.Setup(service => service.RenderStaffInvitation(
				It.IsAny<string>(), It.IsAny<string>()))
			.Returns(envelope);
		var emailService = new Mock<IEmailService>();
		emailService
			.Setup(service => service.SendAsync(
				It.IsAny<EmailRequest>(),
				It.IsAny<string?>(),
				It.IsAny<CancellationToken>()))
			.ReturnsAsync(new EmailSendReceipt(Guid.NewGuid().ToString()));

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = new StaffInvitationEmailJobHandler(
			db, emailService.Object, staffEmails.Object, new EmailLogWriter(db), EmailJobHandlersSpec._Metrics()
		);
		var outcome = await handler.HandleAsync(
			EmailJobHandlersSpec._StaffContext(jobId, invitationId),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		emailService.Verify(
			service => service.SendAsync(
				It.Is<EmailRequest>(request => request.To == envelope.To
					&& request.Subject == envelope.Subject
					&& request.HtmlBody == envelope.HtmlBody),
				jobId.ToString("N"),
				It.IsAny<CancellationToken>()),
			Times.Once
		);
	}

	[Fact]
	public async Task ItShouldCancelWhenInvitationRevokedBeforeTheLockedRead() {
		// #811 order 1: revoke commits BEFORE the handler's locked read → no send.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		await this._SetInvitationStatusAsync(invitationId, InvitationStatus.Revoked);

		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = EmailJobHandlersSpec._StaffHandler(db, sender);
		var outcome = await handler.HandleAsync(
			EmailJobHandlersSpec._StaffContext(jobId, invitationId),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Cancelled>();
		sender.Sends.Should().BeEmpty();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.CancelledIneligible);
	}

	[Fact]
	public async Task ItShouldResendTheFrozenEnvelopeWhenRetryingAfterDomainMutation() {
		// F7: the envelope is frozen on the first attempt; a retry resends the STORED
		// bytes even after the domain row mutates (token rotated), so the provider sees a
		// byte-identical payload under the stable idempotency key.
		var (invitationId, originalToken) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();

		var failing = new ControllableSender {
			FailWith = _ => new EmailProviderTransientException("provider_rejected:transient")
		};
		await using (var db1 = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var outcome = await EmailJobHandlersSpec._StaffHandler(db1, failing)
				.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);
			outcome.Should().BeOfType<JobOutcome.Retry>();
		}

		// The frozen envelope persists across the failed attempt.
		await using (var check = SpecDbHelper.CreateDbContext(this._Fixture)) {
			(await check.EmailPreparedSend.AsNoTracking().AnyAsync(p => p.JobId == jobId))
				.Should().BeTrue();
		}

		// Mutate the domain row — a re-render would now differ.
		await this._RotateInvitationTokenAsync(invitationId);

		var succeeding = new ControllableSender();
		await using (var db2 = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var outcome = await EmailJobHandlersSpec._StaffHandler(db2, succeeding)
				.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId, attempts: 1), CancellationToken.None);
			outcome.Should().BeOfType<JobOutcome.Success>();
		}

		// The second (successful) send carried the ORIGINAL token, not the rotated one.
		succeeding.Sends.Should().HaveCount(1);
		succeeding.Sends[0].Request.HtmlBody.Should().Contain(originalToken);
	}

	[Fact]
	public async Task ItShouldRetryWhenProviderFailsTransiently() {
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender {
			FailWith = _ => new EmailProviderTransientException("provider_rejected:429")
		};

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._StaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);

		outcome.Should().BeOfType<JobOutcome.Retry>();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		// A failed submit NEVER produces a Submitted row.
		(await assertDb.EmailLog.AsNoTracking().AnyAsync(e => e.JobId == jobId)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldScheduleRetryInTheFutureAndGateClaimUntilItElapses() {
		// #810 end-to-end: the handler's Retry is applied by the engine's real transition
		// (TryRequeueAsync), which pushes next_attempt_at into the future. The row must not
		// be claimable before it elapses and must be claimable after — the clock is moved
		// via SQL now() comparison (set next_attempt_at), never by sleeping.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();

		// A real, immediately-due job_queue row for this email job.
		Guid jobId;
		await using (var seed = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var item = new JobQueueItem {
				JobType = InvitationEmailJobs.StaffInvitationV1.JobType,
				Payload = $"{{\"invitationId\":\"{invitationId}\"}}",
				Priority = 100,
				MaxAttempts = 10
			};
			seed.JobQueue.Add(item);
			await seed.SaveChangesAsync();
			if (item.Id is null) {
				throw new InvalidOperationException("job_queue insert did not populate the id.");
			}

			jobId = item.Id.Value;
		}

		// Claim it (engine transition): Pending -> Processing + a fencing lock_token.
		Guid lockToken;
		await using (var claimDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var claimed = await JobQueueProcessor.ClaimBatchAsync(
				claimDb, "spec-worker", leaseSeconds: 60, batchSize: 50, CancellationToken.None
			);
			lockToken = claimed.Single(c => c.Id == jobId).LockToken;
		}

		// The handler classifies the provider failure as Retry.
		await using (var handlerDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var sender = new ControllableSender {
				FailWith = _ => new EmailProviderTransientException("provider_rejected:429")
			};
			var outcome = await EmailJobHandlersSpec._StaffHandler(handlerDb, sender)
				.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);
			outcome.Should().BeOfType<JobOutcome.Retry>();
		}

		// Apply the engine's retry transition — the same call the processor makes.
		await using (var requeueDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var requeued = await JobQueueProcessor.TryRequeueAsync(
				requeueDb, jobId, lockToken, delaySeconds: 300,
				lastError: "provider_rejected:429", CancellationToken.None
			);
			requeued.Should().BeTrue();
		}

		// next_attempt_at is in the future and the attempt counter advanced.
		await using (var assertDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var row = await assertDb.JobQueue.AsNoTracking().SingleAsync(j => j.Id == jobId);
			row.NextAttemptAt.Should().BeAfter(DateTime.UtcNow);
			row.Attempts.Should().Be(1);
		}

		// NOT claimable before next_attempt_at elapses.
		await using (var beforeDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var claimed = await JobQueueProcessor.ClaimBatchAsync(
				beforeDb, "spec-worker", leaseSeconds: 60, batchSize: 50, CancellationToken.None
			);
			claimed.Should().NotContain(c => c.Id == jobId);
		}

		// Move the schedule into the past via SQL (never sleeping) — now claimable.
		await using (var advanceDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			await advanceDb.Database.ExecuteSqlAsync(
				$"UPDATE job_queue SET next_attempt_at = now() - make_interval(secs => 1) WHERE id = {jobId}"
			);
		}

		await using (var afterDb = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var claimed = await JobQueueProcessor.ClaimBatchAsync(
				afterDb, "spec-worker", leaseSeconds: 60, batchSize: 50, CancellationToken.None
			);
			claimed.Should().Contain(c => c.Id == jobId);
		}
	}

	[Fact]
	public async Task ItShouldPermanentlyFailWhenProviderFailsPermanently() {
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender {
			FailWith = _ => new EmailProviderPermanentException("provider_rejected:422")
		};

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._StaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);

		outcome.Should().BeOfType<JobOutcome.PermanentFailure>();
		(await SpecDbHelper.CreateDbContext(this._Fixture).EmailLog.AsNoTracking().AnyAsync(e => e.JobId == jobId
			&& e.Outcome == EmailLogOutcome.Submitted)).Should().BeFalse();
	}

	// Processor-dispatch coverage that observes the DI-registered MemoryEmailAdapter (rather
	// than a locally constructed ControllableSender) lives in the sibling
	// EmailJobHandlersDispatchSpec, which owns an exclusive ApiFixture per test method —
	// see that file's header comment for why.

	[Fact]
	public async Task ItShouldNotResendWhenASubmittedRowAlreadyExists() {
		// Crash-after-send idempotency: a committed Submitted row for this job means the
		// provider already accepted it — a reclaimed run must send nothing.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();

		await using (var seed = SpecDbHelper.CreateDbContext(this._Fixture)) {
			seed.EmailLog.Add(new EmailLog {
				JobId = jobId,
				Kind = EmailKind.StaffInvitation,
				Recipient = "prior@example.com",
				Outcome = EmailLogOutcome.Submitted
			});
			await seed.SaveChangesAsync();
		}

		var sender = new ControllableSender();
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._StaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Sends.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldNotResendWhenACancelledIneligibleRowAlreadyExists() {
		// Step 0 (§5.4) must match EVERY outcome, not just Submitted. Reproduces the
		// lease-loss-after-CancelledIneligible reclaim: an ineligible job commits its
		// email_log(CancelledIneligible) row in its OWN transaction, BEFORE the engine's
		// fenced queue delete. A lease lost in that window lets another worker reclaim the
		// row with the Cancelled row already committed.
		//
		// Under a Submitted-only step 0 the re-run does not match that row, takes the
		// ineligible path again, and WriteCancelledIneligible violates the ux_email_log_job_id
		// unique index (unique on ALL outcomes) — every attempt Retries to MaxAttempts, then
		// the DLQ transaction hits the SAME violation writing PermanentlyFailed for this
		// job_id, rolls back, Faults, and the row stays leased forever with no DLQ row (#810).
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		await this._SetInvitationStatusAsync(invitationId, InvitationStatus.Revoked);
		var jobId = Guid.CreateVersion7();

		// First run: ineligible → commits email_log(CancelledIneligible) for this job_id.
		await using (var first = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var outcome = await EmailJobHandlersSpec._StaffHandler(first, new ControllableSender())
				.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);
			outcome.Should().BeOfType<JobOutcome.Cancelled>();
		}

		await using (var seeded = SpecDbHelper.CreateDbContext(this._Fixture)) {
			var row = await seeded.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
			row.Outcome.Should().Be(EmailLogOutcome.CancelledIneligible);
		}

		// The lease is lost and the job is reclaimed: the SAME job_id runs again against the
		// committed Cancelled row. It must short-circuit — not throw, not resend.
		var sender = new ControllableSender();
		await using var reclaimed = SpecDbHelper.CreateDbContext(this._Fixture);
		var reRun = async () => await EmailJobHandlersSpec._StaffHandler(reclaimed, sender)
			.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId, attempts: 1), CancellationToken.None);

		(await reRun.Should().NotThrowAsync()).Which.Should().BeOfType<JobOutcome.Success>();
		sender.Sends.Should().BeEmpty();

		// Still exactly one row — no second insert was ever attempted.
		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		(await assertDb.EmailLog.AsNoTracking().CountAsync(e => e.JobId == jobId)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldNotSendWhenASubmittedRowAppearsBeforeTheProviderCall() {
		// Step 3a (§5.4, R2-2): two workers can both pass step 0 before either takes the
		// SEND lock, and the fencing token settles the QUEUE row, not an external double
		// send. The domain lock serializes the two SEND transactions, so the second must
		// observe the first's committed Submitted row on the local recheck — the LAST thing
		// before network I/O — and skip the provider. The race is injected inside the
		// locked PrepareAsync, which is exactly the window between step 0's read and the
		// send: without the recheck this handler calls the provider a second time.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = new SubmittedRaceHandler(
			db,
			sender,
			new EmailLogWriter(db),
			EmailJobHandlersSpec._Metrics(),
			() => this._CommitConcurrentSubmittedAsync(jobId, invitationId)
		);

		var outcome = await handler.HandleAsync(
			EmailJobHandlersSpec._StaffContext(jobId, invitationId),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Sends.Should().BeEmpty();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		// The winner's row is the only one — the loser neither sent nor logged.
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.Submitted);
		log.Recipient.Should().Be("race-winner@example.com");

		// The loser still cleans up its scratch before returning Success.
		(await assertDb.EmailPreparedSend.AsNoTracking().AnyAsync(p => p.JobId == jobId))
			.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldWritePermanentlyFailedOnTerminalFailure() {
		// The engine invokes OnTerminalFailureAsync inside the DLQ transaction on the
		// shared context; here we simulate that by calling it and committing.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		await using var transaction = await db.Database.BeginTransactionAsync();
		var context = EmailJobHandlersSpec._StaffContext(jobId, invitationId, lastError: "provider_rejected:422");
		await EmailJobHandlersSpec._StaffHandler(db, new ControllableSender()).OnTerminalFailureAsync(
			context,
			CancellationToken.None
		);
		await db.SaveChangesAsync();
		await transaction.CommitAsync();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.PermanentlyFailed);
		log.LastError.Should().Be("provider_rejected:422");
	}

	[Fact]
	public async Task ItShouldDeadLetterMalformedPayloadWithPlaceholderEmailLogIdentity() {
		var job = new JobQueueItem {
			JobType = InvitationEmailJobs.StaffInvitationV1.JobType,
			Payload = "{\"invitationId\":\"not-a-guid\"}",
			Priority = 100,
			MaxAttempts = 10
		};

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		db.JobQueue.Add(job);
		await db.SaveChangesAsync();

		if (job.Id is null) {
			throw new InvalidOperationException("job_queue insert did not populate the id.");
		}

		var jobId = job.Id.Value;
		var claimed = await JobQueueProcessor.ClaimBatchAsync(
			db,
			"malformed-email-spec",
			leaseSeconds: 60,
			batchSize: 1,
			CancellationToken.None
		);
		var lockToken = claimed.Single(c => c.Id == jobId).LockToken;
		var instance = new JobWorkerInstance();
		var processorMetrics = new JobsMetrics(instance, NullLogger<JobsMetrics>.Instance);
		var processor = new JobQueueProcessor(
			this._Fixture.Factory.Services.GetRequiredService<IServiceScopeFactory>(),
			new JobHandlerRegistry([
				new JobHandlerRegistration(
					InvitationEmailJobs.StaffInvitationV1.JobType,
					serviceProvider => serviceProvider
						.GetRequiredService<StaffInvitationEmailJobHandler>()
				)
			]),
			processorMetrics,
			instance,
			NullLogger<JobQueueProcessor>.Instance
		);

		await processor.ProcessOneAsync(job, lockToken, CancellationToken.None);

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		(await assertDb.JobQueue.AsNoTracking().AnyAsync(j => j.Id == jobId))
			.Should().BeFalse();
		var deadLetter = await assertDb.JobDeadLetter.AsNoTracking()
			.SingleOrDefaultAsync(d => d.OriginalJobId == jobId);

		deadLetter.Should().NotBeNull();
		deadLetter.Required().Payload.Should().Contain("not-a-guid");

		var log = await assertDb.EmailLog.AsNoTracking().SingleOrDefaultAsync(e => e.JobId == jobId);
		log.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldSerializeConcurrentRevokeBehindTheInFlightSend() {
		// #811 order 2 (F8): the handler holds the invitation row lock across the send
		// (paused at the barrier); a concurrent revoke BLOCKS on that lock and cannot
		// preempt the send. The send proceeds (Submitted), then the revoke commits after.
		var (invitationId, _) = await this._SeedStaffInvitationAsync();
		var jobId = Guid.CreateVersion7();

		var sender = new ControllableSender {
			Barrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously),
			ReachedBarrier = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)
		};

		await using var handlerDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var handlerTask = EmailJobHandlersSpec._StaffHandler(handlerDb, sender)
			.HandleAsync(EmailJobHandlersSpec._StaffContext(jobId, invitationId), CancellationToken.None);

		try {
			// Wait until the handler is inside the send, holding the FOR UPDATE lock.
			await sender.ReachedBarrier.Task.WaitAsync(TimeSpan.FromSeconds(10));

			// A concurrent revoke must hit PostgreSQL's lock timeout while the send owns the
			// row lock. This proves the database wait directly instead of relying on elapsed
			// wall-clock timing that can false-green on a slow CI host.
			await using var revokeDb = SpecDbHelper.CreateDbContext(this._Fixture);
			await using var revokeTransaction = await revokeDb.Database.BeginTransactionAsync();
			await revokeDb.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '250ms'");

			var act = async () => await revokeDb.Database.ExecuteSqlAsync(
				$"""
				UPDATE invitations
				SET status = {(int)InvitationStatus.Revoked}, updated_at = now()
				WHERE id = {invitationId}
				"""
			);
			await act.Should().ThrowAsync<PostgresException>()
				.Where(exception => exception.SqlState == PostgresErrorCodes.LockNotAvailable);
			await revokeTransaction.RollbackAsync();
		} finally {
			sender.Barrier.TrySetResult();
			try {
				await handlerTask;
			} catch {
				// Preserve any earlier setup/assertion failure; the normal path re-awaits below.
			}
		}

		(await handlerTask).Should().BeOfType<JobOutcome.Success>();
		await this._SetInvitationStatusAsync(invitationId, InvitationStatus.Revoked);

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		(await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId))
			.Outcome.Should().Be(EmailLogOutcome.Submitted);
	}

	[Fact]
	public async Task ItShouldCancelPasswordResetWhenTokenInvalidAtLockedRead() {
		// The password-reset handler shares the base flow; token validity is the auth
		// eligibility gate. A user without a live token yields CancelledIneligible.
		var userId = await this._SeedUserAsync(withLiveToken: false);
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var handler = new PasswordResetEmailJobHandler(
			db, new EmailService(sender), new AuthEmailService(new EmailService(sender)), new EmailLogWriter(db), EmailJobHandlersSpec._Metrics()
		);
		var context = new JobContext {
			JobId = jobId,
			JobType = AuthEmailJobs.PasswordResetV1.JobType,
			Payload = $"{{\"userId\":\"{userId}\"}}",
			Attempts = 0,
			MaxAttempts = 10
		};

		var outcome = await handler.HandleAsync(context, CancellationToken.None);
		outcome.Should().BeOfType<JobOutcome.Cancelled>();
		sender.Sends.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldSubmitAndLogWhenAJoinedStaffUserIsEligible() {
		// #291: the joined-staff notification handler shares the base flow; an existing,
		// non-suspended user yields one submitted send keyed to the user id.
		var userId = await this._SeedExistingUserAsync(UserStatus.Active);
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._JoinedStaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._JoinedStaffContext(jobId, userId), CancellationToken.None);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sender.Sends.Should().HaveCount(1);
		sender.Sends[0].IdempotencyKey.Should().Be(jobId.ToString("N"));

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.Submitted);
		log.Kind.Should().Be(EmailKind.StaffJoinedNotification);
		log.UserId.Should().Be(userId);
	}

	[Fact]
	public async Task ItShouldCancelJoinedStaffNotificationWhenTheUserIsSuspendedAtLockedRead() {
		// #291: a user suspended between enqueue and the locked read is ineligible —
		// no send, CancelledIneligible terminal row (same contract as the password-reset
		// token gate above).
		var userId = await this._SeedExistingUserAsync(UserStatus.Suspended);
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._JoinedStaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._JoinedStaffContext(jobId, userId), CancellationToken.None);

		outcome.Should().BeOfType<JobOutcome.Cancelled>();
		sender.Sends.Should().BeEmpty();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var log = await assertDb.EmailLog.AsNoTracking().SingleAsync(e => e.JobId == jobId);
		log.Outcome.Should().Be(EmailLogOutcome.CancelledIneligible);
	}

	[Fact]
	public async Task ItShouldSendExactlyOnceWhenTheSameJoinedStaffJobIsInvokedTwice() {
		// #1557: the base step-0 short-circuit must hold FOR THIS HANDLER — a handler
		// that composes its idempotency key from something job-specific, or that does
		// work before the short-circuit, sends twice and the user is told twice they
		// were added. Two invocations with the SAME jobId + payload yield exactly one
		// send and one EmailLog(Submitted) row.
		var userId = await this._SeedExistingUserAsync(UserStatus.Active);
		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using (var db = SpecDbHelper.CreateDbContext(this._Fixture)) {
			await EmailJobHandlersSpec._JoinedStaffHandler(db, sender)
				.HandleAsync(EmailJobHandlersSpec._JoinedStaffContext(jobId, userId), CancellationToken.None);
		}
		await using (var db = SpecDbHelper.CreateDbContext(this._Fixture)) {
			await EmailJobHandlersSpec._JoinedStaffHandler(db, sender)
				.HandleAsync(EmailJobHandlersSpec._JoinedStaffContext(jobId, userId), CancellationToken.None);
		}

		sender.Sends.Should().HaveCount(
			1,
			"[#1557] step-0 short-circuit must prevent a second send: the same " +
				"jobId + payload invoked twice must yield exactly one email, or the user is told " +
				"twice they were added."
		);

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		(await assertDb.EmailLog.AsNoTracking().CountAsync(e => e.JobId == jobId))
			.Should().Be(1);
	}

	[Fact]
	public async Task
	ItShouldReturnCancelledWithUserNotFoundWhenTheUserIsSoftDeletedBeforeTheLockedRead() {
		// #1557: the joined-staff handler's locked eligibility recheck is the
		// linearization point (#811); a user soft-deleted between enqueue and the
		// locked read yields `user_not_found` — no send, no EmailLog row, AND a
		// stable `Reason` on the JobOutcome (owner transparent-failure rule).
		var userId = await this._SeedExistingUserAsync(UserStatus.Active);
		await this._SoftDeleteUserAsync(userId);

		var jobId = Guid.CreateVersion7();
		var sender = new ControllableSender();

		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var outcome = await EmailJobHandlersSpec._JoinedStaffHandler(db, sender)
			.HandleAsync(EmailJobHandlersSpec._JoinedStaffContext(jobId, userId), CancellationToken.None);

		var cancelled = outcome.Should().BeOfType<JobOutcome.Cancelled>().Subject;
		cancelled.Reason.Should().Be(
			"user_not_found",
			"[#1557] the deleted-user branch must carry the exact stable cause; " +
				"JobOutcome.Cancelled.Reason is the public channel through which handlers " +
				"communicate why a no-op happened."
		);
		sender.Sends.Should().BeEmpty();

		await using var assertDb = SpecDbHelper.CreateDbContext(this._Fixture);
		(await assertDb.EmailLog.AsNoTracking().AnyAsync(e => e.JobId == jobId))
			.Should().BeFalse();
	}

	// --- construction helpers -----------------------------------------------------

	private static StaffInvitationEmailJobHandler _StaffHandler(AppDbContext db, IEmailSender sender) {
		return new StaffInvitationEmailJobHandler(db, new EmailService(sender), new StaffEmailService(new EmailService(sender)), new EmailLogWriter(db), EmailJobHandlersSpec._Metrics());
	}

	private static StaffJoinedNotificationEmailJobHandler _JoinedStaffHandler(
		AppDbContext db,
		IEmailSender sender
	) {
		return new StaffJoinedNotificationEmailJobHandler(db, new EmailService(sender), new StaffEmailService(new EmailService(sender)), new EmailLogWriter(db), EmailJobHandlersSpec._Metrics());
	}

	private static JobsMetrics _Metrics() {
		return new JobsMetrics(new JobWorkerInstance(), NullLogger<JobsMetrics>.Instance);
	}

	private static JobContext _StaffContext(
		Guid jobId,
		Guid invitationId,
		int attempts = 0,
		string? lastError = null
	) {
		return new JobContext {
			JobId = jobId,
			JobType = InvitationEmailJobs.StaffInvitationV1.JobType,
			Payload = $"{{\"invitationId\":\"{invitationId}\"}}",
			Attempts = attempts,
			MaxAttempts = 10,
			LastError = lastError
		};
	}

	private static JobContext _JoinedStaffContext(Guid jobId, Guid userId) {
		return new JobContext {
			JobId = jobId,
			JobType = StaffRoleEmailJobs.StaffJoinedNotificationV1.JobType,
			Payload = $"{{\"userId\":\"{userId}\"}}",
			Attempts = 0,
			MaxAttempts = 10
		};
	}

	// --- seeding ------------------------------------------------------------------

	private async Task<Guid> _SeedExistingUserAsync(UserStatus status) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = new User {
			Email = $"joined-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
			Status = status
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private async Task _SoftDeleteUserAsync(Guid userId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		await db.Database.ExecuteSqlAsync(
			$"UPDATE users SET is_deleted = TRUE, deleted_at = now(), updated_at = now() WHERE id = {userId}"
		);
	}

	private async Task<(Guid InvitationId, string Token)> _SeedStaffInvitationAsync() {
		var token = $"tok-{Guid.NewGuid():N}";
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var invitedBy = await StaffUserTestHelper.SeedUserAsync(db);
		var invitation = Invitation.CreateStaffInvitationWithRoles(
			$"invitee-{Guid.NewGuid():N}@example.com",
			new List<Guid>(),
			invitedBy,
			DateTime.UtcNow.AddDays(7),
			token
		);
		invitation.ValidateInvitationType();
		db.Invitation.Add(invitation);
		await db.SaveChangesAsync();
		return (invitation.GetRequiredId(), token);
	}

	// The concurrent worker that won the race: commits an email_log(Submitted) row for the
	// same job on its OWN connection, exactly as the first SEND transaction would.
	private async Task _CommitConcurrentSubmittedAsync(Guid jobId, Guid invitationId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		db.EmailLog.Add(new EmailLog {
			JobId = jobId,
			Kind = EmailKind.StaffInvitation,
			Recipient = "race-winner@example.com",
			Outcome = EmailLogOutcome.Submitted,
			InvitationId = invitationId
		});
		await db.SaveChangesAsync();
	}

	private async Task _SetInvitationStatusAsync(Guid invitationId, InvitationStatus status) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		await db.Database.ExecuteSqlAsync(
			$"UPDATE invitations SET status = {(int)status}, updated_at = now() WHERE id = {invitationId}"
		);
	}

	private async Task _RotateInvitationTokenAsync(Guid invitationId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var token = "rotated-" + Guid.NewGuid().ToString("N");
		await db.Database.ExecuteSqlAsync(
			$"""
			UPDATE invitations
			SET token = {token}, updated_at = now()
			WHERE id = {invitationId}
			"""
		);
	}

	private async Task<Guid> _SeedUserAsync(bool withLiveToken) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = new User {
			Email = $"user-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
			PasswordResetToken = withLiveToken ? $"rt-{Guid.NewGuid():N}" : null,
			PasswordResetTokenExpiresAt = withLiveToken ? DateTime.UtcNow.AddHours(1) : null
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}



	// The step-3a probe: a real EmailJobHandlerBase whose locked prepare also runs an
	// injection hook. PrepareAsync is the seam the spec's race needs — it runs after step
	// 0's email_log read and before the provider call, so a Submitted row committed there
	// is invisible to step 0 and visible only to step 3a's recheck.
	private sealed class SubmittedRaceHandler : EmailJobHandlerBase<StaffInvitationEmailPayload> {
		private readonly Func<Task> _InjectConcurrentSubmittedAsync;

		public SubmittedRaceHandler(
			AppDbContext db,
			IEmailSender sender,
			IEmailLogWriter logWriter,
			JobsMetrics metrics,
			Func<Task> injectConcurrentSubmittedAsync
		) : base(db, new EmailService(sender), logWriter, metrics) {
			this._InjectConcurrentSubmittedAsync = injectConcurrentSubmittedAsync;
		}

		public override string JobType {
			get { return InvitationEmailJobs.StaffInvitationV1.JobType; }
		}

		protected override EmailKind Kind {
			get { return EmailKind.StaffInvitation; }
		}

		protected override async Task<EmailJobPreparation> PrepareAsync(
			StaffInvitationEmailPayload payload,
			CancellationToken cancellationToken
		) {
			await this.LockRowAsync("invitations", payload.InvitationId, cancellationToken);

			var invitationQuery =
				from candidate in this.Db.Invitation
				where candidate.Id == payload.InvitationId
				select candidate;
			var invitation = await invitationQuery.FirstAsync(cancellationToken);

			// email_log has no lock conflict with the invitations row this transaction
			// holds, so the winner commits without blocking on us.
			await this._InjectConcurrentSubmittedAsync();

			return new EmailJobPreparation.Ready(
				EmailTemplates.StaffInvitation(invitation.Email, invitation.Token),
				invitation.Email,
				payload.InvitationId,
				null
			);
		}

		protected override Task<EmailTerminalIdentity> ResolveTerminalIdentityAsync(
			StaffInvitationEmailPayload payload,
			CancellationToken cancellationToken
		) {
			return Task.FromResult(
				new EmailTerminalIdentity("race-loser@example.com", payload.InvitationId, null)
			);
		}
	}

	// A deterministic IEmailSender: optional classified failure, optional barrier to
	// pause the send while the handler holds the row lock (the #811 order-2 test).
	private sealed class ControllableSender : IEmailSender {
		public List<(EmailRequest Request, string? IdempotencyKey)> Sends { get; } = new();
		public Func<EmailRequest, EmailProviderException?>? FailWith { get; set; }
		public TaskCompletionSource? Barrier { get; set; }
		public TaskCompletionSource? ReachedBarrier { get; set; }

		public async Task<EmailSendReceipt> SendAsync(
			EmailRequest request,
			string? idempotencyKey = null,
			CancellationToken cancellationToken = default
		) {
			if (this.Barrier is not null) {
				this.ReachedBarrier?.TrySetResult();
				await this.Barrier.Task;
			}

			if (this.FailWith?.Invoke(request) is { } failure) {
				throw failure;
			}

			this.Sends.Add((request, idempotencyKey));
			return new EmailSendReceipt(Guid.NewGuid().ToString());
		}
	}
}
