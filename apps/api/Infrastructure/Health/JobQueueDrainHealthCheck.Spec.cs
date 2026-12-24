using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;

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

	// Issue #2036, red against the pre-change predicate: a worker that claims
	// every job, fails it at once and requeues it with a backoff leaves no row
	// due past the threshold, so the stall predicate alone answers Healthy.
	// Rows that failed twice and wait for another attempt are the shape that
	// must flip the surface, and it must name the failure — never the absence
	// of a drain, which would send an operator to restart a running worker.
	[Fact]
	public async Task ItShouldRefuseDrainWhenEveryPublicationJobIsFailingAndRescheduled() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			await JobQueueDrainHealthCheckSpec._InsertRetryingJobsAsync(
				db,
				PublishingJobs.PublishPublicationV1JobType,
				count: 3
			);

			using var response = await this._Http.GetAsync("/health/drain");
			var body = await response.Content.ReadAsStringAsync();

			response.StatusCode.Should().Be(
				HttpStatusCode.ServiceUnavailable,
				"the surface must refuse while the queue keeps failing and retrying its jobs"
			);
			HealthTestHelper.AssertPublicHealthBody(body);
			body.Should().Contain(
				HealthCheckMessages.ScheduledPublicationsFailingAndBeingRetried,
				"the cause is repeated failure, said in product words"
			);
			body.Should().NotContain(
				HealthCheckMessages.ScheduledPublicationsNotBeingSent,
				"the no-worker sentence would name the wrong cause here"
			);

			// The containment the stalled case proves must hold for this failure
			// too: the drain surface never influences routing.
			using var ready = await this._Http.GetAsync("/health/ready");
			ready.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"readiness must stay green: a failing queue is not a reason to stop routing"
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	// Issue #2036 false-alarm guard: one poison job keeps retrying while its
	// siblings succeed — success is a HARD delete, so by the time the probe runs
	// the queue holds exactly one retried row. A service-wide alarm would be
	// wrong: the product row carries its own Failed cause, and the other work
	// completed.
	[Fact]
	public async Task ItShouldStayHealthyWhenASingleJobKeepsFailingWhileOtherJobsSucceed() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		try {
			await JobQueueDrainHealthCheckSpec._InsertRetryingJobsAsync(
				db,
				PublishingJobs.PublishPublicationV1JobType,
				count: 1
			);

			// First-attempt rows stand for the jobs that succeeded: the engine
			// hard-deletes a row on success, which is what this delete models.
			db.JobQueue.Add(new JobQueueItem {
				JobType = PublishingJobs.PublishPublicationV1JobType,
				Status = JobQueueStatus.Pending,
				NextAttemptAt = DateTime.UtcNow.AddSeconds(-5),
			});
			await db.SaveChangesAsync();
			await db.JobQueue.Where(job => job.Attempts == 0).ExecuteDeleteAsync();

			using var response = await this._Http.GetAsync("/health/drain");
			response.StatusCode.Should().Be(
				HttpStatusCode.OK,
				"one retried job among successful ones is a per-publication incident, not a service outage"
			);
			var report = await response.Content.ReadFromJsonAsync<HealthTestHelper.HealthReportJson>();
			report.Should().NotBeNull();
			Assert.NotNull(report);
			report.Status.Should().Be("Healthy");
			Assert.NotNull(report.Checks);
			report.Checks.Should().ContainSingle(check =>
				check.Name == "scheduled publication delivery"
					&& check.Description == HealthCheckMessages.ScheduledPublicationsBeingSent
			);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	[Fact]
	public async Task ItShouldReportDrainHealthyWhenTheJobQueueIsEmpty() {
		// An idle queue is the normal steady state: nothing due, nothing
		// retrying, so nothing to report.
		using var response = await this._Http.GetAsync("/health/drain");

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var report = await response.Content.ReadFromJsonAsync<HealthTestHelper.HealthReportJson>();
		report.Should().NotBeNull();
		Assert.NotNull(report);
		report.Status.Should().Be("Healthy");
		Assert.NotNull(report.Checks);
		report.Checks.Should().ContainSingle(check =>
			check.Name == "scheduled publication delivery"
				&& check.Description == HealthCheckMessages.ScheduledPublicationsBeingSent
		);
	}

	// Issue #2036: the sentence names the SCOPE of the failure — one publication
	// job kind reads as a provider outage, one other kind as that kind failing,
	// several kinds as several — without ever naming a job type or echoing
	// last_error on the public surface.
	public static TheoryData<string[], string> RetryStormScopes {
		get {
			return new TheoryData<string[], string> {
				{
					[PublishingJobs.PublishPublicationV1JobType],
					HealthCheckMessages.ScheduledPublicationsFailingAndBeingRetried
				},
				{
					[AuthEmailJobs.VerifyEmailV1.JobType],
					HealthCheckMessages.OneKindOfBackgroundWorkFailingAndBeingRetried
				},
				{
					[
						PublishingJobs.PublishPublicationV1JobType,
						AuthEmailJobs.VerifyEmailV1.JobType,
					],
					HealthCheckMessages.SeveralKindsOfBackgroundWorkFailingAndBeingRetried
				},
			};
		}
	}

	[Theory]
	[MemberData(nameof(JobQueueDrainHealthCheckSpec.RetryStormScopes))]
	public async Task ItShouldNameTheScopeOfARetryStorm(
		string[] jobTypes,
		string expectedDescription
	) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var check = new JobQueueDrainHealthCheck(
			db,
			new CapturingLogger<JobQueueDrainHealthCheck>(),
			new HealthCheckLogGate()
		);

		try {
			foreach (var jobType in jobTypes) {
				await JobQueueDrainHealthCheckSpec._InsertRetryingJobsAsync(db, jobType, count: 2);
			}

			var result = await check.CheckHealthAsync(new HealthCheckContext());

			result.Status.Should().Be(
				HealthStatus.Unhealthy,
				"two failed attempts on more than one job is a storm, whatever the job type"
			);
			result.Description.Should().Be(expectedDescription);
		} finally {
			await db.JobQueue.ExecuteDeleteAsync();
		}
	}

	// A row as a fail-fast worker leaves it: claimed, failed, requeued with a
	// backoff — so next_attempt_at is in the FUTURE and the stall predicate
	// cannot see it.
	private static async Task _InsertRetryingJobsAsync(
		AppDbContext db,
		string jobType,
		int count
	) {
		for (var index = 0; index < count; index++) {
			db.JobQueue.Add(new JobQueueItem {
				JobType = jobType,
				Status = JobQueueStatus.Pending,
				Attempts = 2,
				NextAttemptAt = DateTime.UtcNow.AddSeconds(30),
				LastError = "the provider returned 503",
			});
		}

		await db.SaveChangesAsync();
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
