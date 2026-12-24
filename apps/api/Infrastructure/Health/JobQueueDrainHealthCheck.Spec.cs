using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// HTTP-level integration spec for the api/worker drain guard (issue #1716):
/// under <c>APP_ROLE=api</c> alone NOTHING consumes job_queue, so a "publish
/// now" enqueues a delivery job and the publication stays <c>Scheduled</c>
/// until a SEPARATE worker claims the row. That failure used to be silent; this
/// guard makes the api expose it on the NON-ROUTING <c>/health/drain</c>
/// surface: 503 with the cause once a due job has sat unclaimed past the
/// drain-stall threshold, while <c>/health/ready</c> keeps returning 200 — a
/// stalled worker must never take the whole api offline (review round 2).
/// Every assertion runs against the REAL health endpoints of the integration
/// host, over a REAL job_queue row.
/// </summary>
public sealed class JobQueueDrainHealthCheckSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;

	public JobQueueDrainHealthCheckSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
	}

	[Fact]
	public async Task ItShouldRefuseDrainAndNameTheCauseWhenDueJobsStayUnclaimed() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;

		try {
			await JobQueueDrainHealthCheckSpec._InsertStalledPendingJobAsync(db, stallThreshold);

			using var response = await this._Http.GetAsync("/health/drain");
			var body = await response.Content.ReadAsStringAsync();

			response.StatusCode.Should().Be(
				HttpStatusCode.ServiceUnavailable,
				"the drain surface must refuse while a due job sits unclaimed past the threshold"
			);
			// Issue #2037: the public body names the failing check and the
			// product-language cause ("scheduled publications are not being sent"),
			// never the internal naming — no job type, table name, APP_ROLE, or
			// docker command. The operational detail is asserted in
			// HealthEndpointPublicSurfaceSpec as the negative of the same shape.
			body.Should().Contain(
				"scheduled publication delivery",
				"the public check is named in product language"
			);
			body.Should().Contain(
				"publications",
				"the cause names the product consequence in plain words"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	// The proof of the review-round-2 shape: when the worker is down, the api
	// KEEPS SERVING. The readiness endpoint the routing probe hits (/health/ready
	// in dokploy.yml) must stay 200, the general /health report must stay 200,
	// liveness must stay 200, and a REAL product request (the anonymous active
	// system notices surface) must still route and answer — while the stall stays
	// loud on its own /health/drain surface.
	[Fact]
	public async Task ItShouldKeepServingRequestsWhileTheQueueIsStalled() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;

		try {
			await JobQueueDrainHealthCheckSpec._InsertStalledPendingJobAsync(db, stallThreshold);

			using var ready = await this._Http.GetAsync("/health/ready");
			ready.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"readiness must stay green: a stalled queue is not a reason to stop routing to the api"
			);

			using var aggregate = await this._Http.GetAsync("/health");
			aggregate.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"the /health report must stay green while the queue is stalled"
			);

			using var live = await this._Http.GetAsync("/health/live");
			live.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"liveness must stay green while the queue is stalled"
			);

			using var product = await this._Http.GetAsync("/notices/active");
			product.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"a real product request must still route and be served while the queue is stalled"
			);

			using var drain = await this._Http.GetAsync("/health/drain");
			drain.StatusCode.Should().Be(
				HttpStatusCode.ServiceUnavailable,
				"the stall must stay loud on its own drain surface"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldRestoreDrainHealthOnceTheStalledJobIsConsumed() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
			await JobQueueDrainHealthCheckSpec._InsertStalledPendingJobAsync(db, stallThreshold);

			using var stalled = await this._Http.GetAsync("/health/drain");
			stalled.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);

			// The worker claims the row (status -> Processing), i.e. the drain
			// resumes: the drain surface must recover.
			await db.JobQueue.ExecuteUpdateAsync(job => job
				.SetProperty(row => row.Status, JobQueueStatus.Processing));

			using var drained = await this._Http.GetAsync("/health/drain");
			drained.StatusCode.Should().Be(HttpStatusCode.OK);
			var report = await drained.Content.ReadFromJsonAsync<HealthTestHelper.HealthReportJson>();
			report.Should().NotBeNull();
			Assert.NotNull(report);
			report.Status.Should().Be("Healthy");
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldReportDrainHealthyWhenTheJobIsClaimedByAWorkerAlready() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			// A worker claimed and leased the row long ago (status Processing):
			// it is not waiting for a claimant, so the queue is being drained.
			var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
			var backdated = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

			var claimed = new JobQueueItem {
				JobType = PublishingJobs.PublishPublicationV1JobType,
				Status = JobQueueStatus.Processing,
				NextAttemptAt = backdated,
				LockedUntil = DateTime.UtcNow.AddSeconds(300),
			};
			db.JobQueue.Add(claimed);
			await db.SaveChangesAsync();

			using var response = await this._Http.GetAsync("/health/drain");
			response.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"a claimed (Processing) row is not waiting for a worker"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldReportDrainHealthyWhileDueJobsAreStillYoungerThanTheStallThreshold() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			// Due (next_attempt_at <= now()) but freshly enqueued: a healthy
			// worker claims it within the poll interval, so the drain surface
			// must not flip on the grace window.
			db.JobQueue.Add(new JobQueueItem {
				JobType = PublishingJobs.PublishPublicationV1JobType,
				Status = JobQueueStatus.Pending,
				NextAttemptAt = DateTime.UtcNow.AddSeconds(-5),
			});
			await db.SaveChangesAsync();

			using var response = await this._Http.GetAsync("/health/drain");
			response.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"a due job younger than the stall threshold is not a stalled queue"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldReportDrainHealthyWhenTheJobIsNotYetDue() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			// A scheduled future job (e.g. a post scheduled for tomorrow) is
			// deliberately not claimable yet — it must never count as stalled.
			db.JobQueue.Add(new JobQueueItem {
				JobType = PublishingJobs.PublishPublicationV1JobType,
				Status = JobQueueStatus.Pending,
				NextAttemptAt = DateTime.UtcNow.AddDays(1),
			});
			await db.SaveChangesAsync();

			using var response = await this._Http.GetAsync("/health/drain");
			response.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"a not-yet-due job must not trip the drain guard"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldCaptureOneStructuredWarningForRepeatedDrainFailures() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var logger = new CapturingLogger<JobQueueDrainHealthCheck>();
		var logGate = new HealthCheckLogGate();
		var check = new JobQueueDrainHealthCheck(db, logger, logGate);
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;

		try {
			await JobQueueDrainHealthCheckSpec._InsertStalledPendingJobAsync(db, stallThreshold);

			var first = await check.CheckHealthAsync(new HealthCheckContext());
			var second = await check.CheckHealthAsync(new HealthCheckContext());

			first.Status.Should().Be(HealthStatus.Unhealthy);
			second.Status.Should().Be(HealthStatus.Unhealthy);
			var warning = logger.Warnings.Should().ContainSingle(
				"repeated unauthenticated drain probes must not amplify warnings"
			).Subject;
			warning.State.Should().Contain(pair =>
				pair.Key == "HealthCheck" && JobQueueDrainHealthCheckSpec.Equals(pair.Value, "scheduled publication delivery")
			);
			warning.State.Should().Contain(pair =>
				pair.Key == "StalledJobCount" && JobQueueDrainHealthCheckSpec.Equals(pair.Value, 1)
			);
			var oldestAge = warning.State.Single(
				pair => pair.Key == "OldestJobAgeSeconds"
			).Value;
			oldestAge.Should().BeOfType<int>();
			if (oldestAge is not int oldestAgeValue) {
				throw new InvalidOperationException("The oldest age log field was not an integer.");
			}
			oldestAgeValue.Should().BeGreaterThanOrEqualTo(stallThreshold);
			warning.State.Should().Contain(pair =>
				pair.Key == "SampleJobTypes"
					&& JobQueueDrainHealthCheckSpec.Equals(pair.Value, PublishingJobs.PublishPublicationV1JobType)
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldExposeTheStallReasonOnTheDrainBody() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;

		try {
			await JobQueueDrainHealthCheckSpec._InsertStalledPendingJobAsync(db, stallThreshold);

			using var response = await this._Http.GetAsync("/health/drain");
			var report = await response.Content.ReadFromJsonAsync<HealthTestHelper.HealthReportJson>();

			report.Should().NotBeNull();
			Assert.NotNull(report);
			report.Status.Should().Be("Unhealthy");
			var drainCheck = report.Checks?.FirstOrDefault(check =>
				check.Name == "scheduled publication delivery");
			drainCheck.Should().NotBeNull("the failing check is present in the report");
			Assert.NotNull(drainCheck);
			// Issue #2037: the description on the public surface names the
			// product consequence ("scheduled publications are not being sent").
			// Internal naming (job type, APP_ROLE=worker) is asserted absent in
			// HealthEndpointPublicSurfaceSpec and reaches the operator through
			// the protected log instead.
			drainCheck.Description.Should().Contain(
				"publications",
				"the cause names the product consequence in plain words"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	// --- second signal: due publications that were not delivered -------------------

	[Fact]
	public async Task ItShouldRefuseDrainAfterTheFailingPublicationJobsAreDeadLettered() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var due = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, due
			);
			await JobQueueDrainHealthCheckSpec._AddFailingPublicationJobsAsync(db, count: 2);

			var processor = this._CreateProcessor(new AlwaysFailingPublicationHandler());
			await processor.ProcessBatchAsync(CancellationToken.None);

			// The fail-fast worker requeued both rows with a future backoff, so no due
			// job is stranded; the surface still refuses because nothing was sent.
			await this._AssertUndeliveredPublicationsAsync();

			await JobQueueDrainHealthCheckSpec._MakeRequeuedJobsDueAsync(db);
			await processor.ProcessBatchAsync(CancellationToken.None);

			(await db.JobQueue.CountAsync(
				job => job.JobType == PublishingJobs.PublishPublicationV1JobType
			)).Should().Be(0);
			(await db.JobDeadLetter.CountAsync(
				letter => letter.JobType == PublishingJobs.PublishPublicationV1JobType
			)).Should().Be(2);

			// The dead letters do not hide it: the publication rows still say unsent.
			await this._AssertUndeliveredPublicationsAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	[Fact]
	public async Task ItShouldStayHealthyWhenADuePublicationWasPublished() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var due = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Published, null, due
			);
			await JobQueueDrainHealthCheckSpec._AddFailingPublicationJobsAsync(db, count: 2);

			var processor = this._CreateProcessor(new AlwaysFailingPublicationHandler());
			await JobQueueDrainHealthCheckSpec._RunFailingPublicationJobsToDeadLetterAsync(
				db, processor
			);

			(await db.JobDeadLetter.CountAsync(
				letter => letter.JobType == PublishingJobs.PublishPublicationV1JobType
			)).Should().Be(2);
			await this._AssertDrainHealthyAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	[Fact]
	public async Task ItShouldStayHealthyWhenASingleDuePublicationWasNotSent() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var due = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.RetryLater, due,
				PublicationFailureReason.AttemptsExhausted
			);

			await this._AssertDrainHealthyAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	[Fact]
	public async Task ItShouldReportDrainHealthyWhenNoWorkIsDue() {
		await this._AssertDrainHealthyAsync();
	}

	[Fact]
	public async Task ItShouldStayHealthyWhenTheOnlyUnsentPublicationsAreOlderThanAnHour() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var older = DateTime.UtcNow.AddMinutes(-90);

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, older
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Scheduled, null, older
			);

			await this._AssertDrainHealthyAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	[Fact]
	public async Task ItShouldStayHealthyWhenTheDuePublicationsStoppedOnAPerPostCause() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var due = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.FixContent, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.Reconnect, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.Unsupported, due
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Paused,
				PublicationFailureCategory.Reconnect, due
			);
			// Deliberately not sent, not an outage: an unusable organisation, a
			// provider the operator switched off, a post missed while paused.
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Paused,
				PublicationFailureCategory.RetryLater, due,
				PublicationFailureReason.OrganisationUnusable
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.RetryLater, due,
				PublicationFailureReason.OperatorDisabled
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Paused,
				PublicationFailureCategory.RetryLater, due,
				PublicationFailureReason.MissedWhilePaused
			);

			await this._AssertDrainHealthyAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	[Fact]
	public async Task ItShouldRefuseDrainWhenTwoDuePublicationsStoppedOnDeliveryCauses() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var stallThreshold = AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS;
		var (tenantId, accountId, userId) =
			await JobQueueDrainHealthCheckSpec._SeedPublicationTenantAsync(db);
		var due = DateTime.UtcNow.AddSeconds(-(stallThreshold + 60));

		try {
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Failed,
				PublicationFailureCategory.RetryLater, due,
				PublicationFailureReason.AttemptsExhausted
			);
			await JobQueueDrainHealthCheckSpec._AddPublicationAsync(
				db, tenantId, accountId, userId, PublicationStatus.Paused,
				PublicationFailureCategory.NeedsReview, due
			);

			await this._AssertUndeliveredPublicationsAsync();
		} finally {
			await JobQueueDrainHealthCheckSpec._DeletePublicationTenantAsync(db, tenantId, userId);
		}
	}

	private async Task _AssertUndeliveredPublicationsAsync() {
		using var response = await this._Http.GetAsync("/health/drain");
		var body = await response.Content.ReadAsStringAsync();

		response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable, body);
		HealthTestHelper.AssertPublicHealthBody(body);
		body.Should().Contain(HealthCheckMessages.ScheduledPublicationsCouldNotBeSent);
		body.Should().NotContain(HealthCheckMessages.ScheduledPublicationsNotBeingSent);
	}

	private async Task _AssertDrainHealthyAsync() {
		using var response = await this._Http.GetAsync("/health/drain");
		var body = await response.Content.ReadAsStringAsync();

		response.StatusCode.Should().Be(HttpStatusCode.OK, body);
		HealthTestHelper.AssertPublicHealthBody(body);
		body.Should().Contain(HealthCheckMessages.ScheduledPublicationsBeingSent);
	}

	private JobQueueProcessor _CreateProcessor(IJobHandler handler) {
		var instance = new JobWorkerInstance();
		var registrations = new[] {
			new JobHandlerRegistration(handler.JobType, _ => handler),
		};

		return new JobQueueProcessor(
			this._Fixture.Factory.Services.GetRequiredService<IServiceScopeFactory>(),
			new JobHandlerRegistry(registrations),
			new JobsMetrics(instance, NullLogger<JobsMetrics>.Instance),
			instance,
			NullLogger<JobQueueProcessor>.Instance,
			null,
			new JobQueueProcessorOptions()
		);
	}

	private static async Task<(Guid TenantId, Guid AccountId, Guid UserId)>
		_SeedPublicationTenantAsync(AppDbContext db) {
		var tenant = new Tenant {
			Name = $"drain-pub-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 10,
		};
		var user = new User {
			Email = $"drain-pub-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
		};
		db.Tenant.Add(tenant);
		db.User.Add(user);
		await db.SaveChangesAsync();

		var account = new SocialAccount {
			TenantId = tenant.GetRequiredId(),
			ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
			DisplayHandle = "@drain.spec",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.SocialAccount.Add(account);
		await db.SaveChangesAsync();

		return (tenant.GetRequiredId(), account.GetRequiredId(), user.GetRequiredId());
	}

	private static async Task _AddPublicationAsync(
		AppDbContext db,
		Guid tenantId,
		Guid accountId,
		Guid userId,
		PublicationStatus status,
		PublicationFailureCategory? category,
		DateTime scheduledAtUtc,
		PublicationFailureReason? reason = null
	) {
		var post = new Post {
			TenantId = tenantId,
			Body = "drain spec body",
			CreatedByUserId = userId,
		};
		db.Post.Add(post);
		await db.SaveChangesAsync();

		db.Publication.Add(new Publication {
			TenantId = tenantId,
			PostId = post.GetRequiredId(),
			SocialAccountId = accountId,
			Status = status,
			FailureCategory = category,
			FailureReason = reason,
			ScheduledAtUtc = scheduledAtUtc,
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = $"drain-pub-{Guid.NewGuid():N}",
		});
		await db.SaveChangesAsync();
	}

	private static async Task _AddFailingPublicationJobsAsync(AppDbContext db, int count) {
		for (var index = 0; index < count; index++) {
			db.JobQueue.Add(new JobQueueItem {
				JobType = PublishingJobs.PublishPublicationV1JobType,
				Status = JobQueueStatus.Pending,
				MaxAttempts = 2,
				NextAttemptAt = DateTime.UtcNow.AddSeconds(-1),
			});
		}

		await db.SaveChangesAsync();
	}

	private static async Task _RunFailingPublicationJobsToDeadLetterAsync(
		AppDbContext db,
		JobQueueProcessor processor
	) {
		await processor.ProcessBatchAsync(CancellationToken.None);
		await JobQueueDrainHealthCheckSpec._MakeRequeuedJobsDueAsync(db);
		await processor.ProcessBatchAsync(CancellationToken.None);
	}

	private static async Task _MakeRequeuedJobsDueAsync(AppDbContext db) {
		await db.JobQueue
			.Where(job => job.JobType == PublishingJobs.PublishPublicationV1JobType)
			.ExecuteUpdateAsync(setters =>
				setters.SetProperty(job => job.NextAttemptAt, DateTime.UtcNow));
	}

	private static async Task _DeletePublicationTenantAsync(
		AppDbContext db,
		Guid tenantId,
		Guid userId
	) {
		await db.JobDeadLetter
			.Where(letter => letter.JobType == PublishingJobs.PublishPublicationV1JobType)
			.ExecuteDeleteAsync();
		await db.JobQueue
			.Where(job => job.JobType == PublishingJobs.PublishPublicationV1JobType)
			.ExecuteDeleteAsync();
		await db.Publication
			.IgnoreQueryFilters()
			.Where(publication => publication.TenantId == tenantId)
			.ExecuteDeleteAsync();
		await db.Post
			.IgnoreQueryFilters()
			.Where(post => post.TenantId == tenantId)
			.ExecuteDeleteAsync();
		await db.SocialAccount
			.IgnoreQueryFilters()
			.Where(account => account.TenantId == tenantId)
			.ExecuteDeleteAsync();
		await db.Tenant.Where(tenant => tenant.Id == tenantId).ExecuteDeleteAsync();
		await db.User.Where(user => user.Id == userId).ExecuteDeleteAsync();
	}

	private sealed class AlwaysFailingPublicationHandler : IJobHandler {
		public string JobType {
			get { return PublishingJobs.PublishPublicationV1JobType; }
		}

		public Task<JobOutcome> HandleAsync(
			JobContext context,
			CancellationToken cancellationToken
		) {
			return Task.FromResult<JobOutcome>(
				new JobOutcome.Retry(Error: "the provider returned 503")
			);
		}

		public Task OnTerminalFailureAsync(
			JobContext context,
			CancellationToken cancellationToken
		) {
			return Task.CompletedTask;
		}
	}

	// A REAL due job enqueued exactly as publish-now does (the trusted boundary),
	// then backdated past the stall threshold so it reads as stranded.
	private static async Task _InsertStalledPendingJobAsync(
		AppDbContext db,
		int stallThresholdSeconds
	) {
		var backdated = DateTime.UtcNow.AddSeconds(-(stallThresholdSeconds + 60));

		var stalled = new JobQueueItem {
			JobType = PublishingJobs.PublishPublicationV1JobType,
			Status = JobQueueStatus.Pending,
			NextAttemptAt = backdated,
		};
		db.JobQueue.Add(stalled);
		await db.SaveChangesAsync();
	}

}
