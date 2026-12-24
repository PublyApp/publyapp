using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;

namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// Drain guard for the deployed api/worker split (issue #1716): the api
/// process has NO job consumer, so a "publish now" enqueues into the queue and
/// the publication stays <c>Scheduled</c> until a SEPARATE worker claims the
/// row. When no worker is draining the queue, that failure used to be silent.
/// This check makes it loud once a DUE job has sat unclaimed for longer than
/// <c>JOB_QUEUE_DRAIN_STALL_SECONDS</c>.
/// <para>
/// The check lives on the NON-ROUTING <c>/health/drain</c> surface only.
/// Readiness probes decide ROUTING, and the api can serve every request while
/// the worker is down — only background drain stalls, and only the worker can
/// fix that. A probe that answers "is a dependency healthy" must never be
/// allowed to take the api offline (review round 2): the drain surface names
/// the cause (503 + plain words) for an operator or monitor, while
/// <c>/health/ready</c> keeps returning 200.
/// </para>
/// <para>
/// Issue #2036: "is a due job unclaimed?" is only half the question; the other
/// half is "is the queue making progress?". A worker that claims a job, fails it
/// at once and requeues it with a backoff leaves every row either briefly
/// <c>Processing</c> or <c>Pending</c> with a FUTURE <c>next_attempt_at</c>, so
/// the stall predicate below matches nothing and the surface would certify a
/// queue that never reaches a terminal success. The second signal counts the rows
/// that keep failing: success and dead-letter both hard-delete their row, so
/// <c>attempts</c> on a still-pending row is the only durable evidence that a
/// job failed and is waiting for another try. Two or more such rows is a retry
/// storm and is reported with its own cause; a single retried row is a poison
/// job whose siblings succeed, and stays out of a service-wide alarm.
/// </para>
/// <para>
/// Issue #2037: the description this check writes to the health response is
/// the PUBLIC surface — anyone can read it, unauthenticated and rate-limit
/// exempt. The wording is therefore kept to a product consequence ("scheduled
/// publications are not being sent") so a monitoring system knows the system
/// is degraded without learning internal naming. The operational detail — the
/// job type, queue depth, age of the oldest stranded job, the stall threshold,
/// and the next action — is logged at <see cref="LogLevel.Warning"/> on the
/// protected logger so an operator can read it from the durable log stream.
/// </para>
/// </summary>
public sealed class JobQueueDrainHealthCheck : IHealthCheck {
	// Issue #2036: a row that failed twice survived a whole backoff window, so
	// it is no longer a one-off transient error. TWO such rows is a retry storm:
	// that class of work reaches no terminal success however busy the worker
	// looks. A single retried row is deliberately NOT enough — one poison job
	// whose siblings succeed must not make the whole delivery surface unhealthy.
	private const int _RetryStormMinimumAttempts = 2;
	private const int _RetryStormMinimumRetryingRows = 2;

	private readonly AppDbContext _DbContext;
	private readonly TimeSpan _StallThreshold;
	private readonly ILogger<JobQueueDrainHealthCheck> _Logger;
	private readonly HealthCheckLogGate _LogGate;

	public JobQueueDrainHealthCheck(
		AppDbContext dbContext,
		ILogger<JobQueueDrainHealthCheck> logger,
		HealthCheckLogGate logGate
	) {
		this._DbContext = dbContext;
		this._Logger = logger;
		this._LogGate = logGate;
		this._StallThreshold = TimeSpan.FromSeconds(
			AppEnvironment.Instance.JOB_QUEUE_DRAIN_STALL_SECONDS
		);
	}

	public async Task<HealthCheckResult> CheckHealthAsync(
		HealthCheckContext context,
		CancellationToken cancellationToken = default
	) {
		try {
			var now = DateTime.UtcNow;
			var cutoff = now - this._StallThreshold;

			// The same due predicate the worker's claim uses (status = Pending AND
			// next_attempt_at <= now()); the oldest-first ordering keeps the oldest
			// stranded job visible in the log entry.
			var staleJobs = await this._DbContext.JobQueue
				.Where(job =>
					job.Status == JobQueueStatus.Pending
					&& job.NextAttemptAt <= now
					&& job.NextAttemptAt < cutoff)
				.OrderBy(job => job.NextAttemptAt)
				.Select(job => new StalledJob(job.JobType, job.NextAttemptAt))
				.ToListAsync(cancellationToken);

			if (staleJobs.Count > 0) {
				return this._RefuseForUnclaimedJobs(staleJobs, now);
			}

			// Issue #2036: the rows the stall predicate cannot see — claimed,
			// failed, requeued with a backoff, so never due past the threshold.
			// Success and dead-letter hard-delete their row, so "attempts" on a
			// still-pending row is the only durable evidence of a repeated failure.
			var retryingJobTypes = await this._FindRetryingJobTypesAsync(cancellationToken);
			var retryingJobCount = retryingJobTypes.Sum(group => group.RetryingCount);

			if (retryingJobCount >= JobQueueDrainHealthCheck._RetryStormMinimumRetryingRows) {
				return this._RefuseForRetryStorm(retryingJobTypes);
			}

			if (
				this._LogGate.ShouldLog(
					HealthCheckMessages.JobQueueDrainRegistrationName,
					HealthStatus.Healthy,
					failureReason: null,
					DateTimeOffset.UtcNow
				)
			) {
				if (this._Logger.IsEnabled(LogLevel.Information)) {
					this._Logger.LogInformation(
						"Health check {HealthCheck} recovered with status {HealthStatus}.",
						HealthCheckMessages.PublicationDeliveryName,
						HealthStatus.Healthy
					);
				}
			}

			return HealthCheckResult.Healthy(
				HealthCheckMessages.ScheduledPublicationsBeingSent
			);
		} catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
			throw;
		} catch (Exception ex) {
			// The queue cannot be judged, so the drain surface must not declare
			// itself healthy: "I cannot tell" is a loud failure by itself.
			if (
				this._LogGate.ShouldLog(
					HealthCheckMessages.JobQueueDrainRegistrationName,
					HealthStatus.Unhealthy,
					"database_unreachable",
					DateTimeOffset.UtcNow
				)
			) {
				this._Logger.LogWarning(
					"Health check {HealthCheck} is unhealthy: {FailureReason}.",
					HealthCheckMessages.PublicationDeliveryName,
					"database_unreachable"
				);
			}
			return HealthCheckResult.Unhealthy(
				HealthCheckMessages.DatabaseUnreachable,
				ex
			);
		}
	}

	// Issue #2036: the rows a fail-fast worker leaves behind are Pending with a
	// FUTURE next_attempt_at and a non-zero attempts count. The claim partial
	// index (status = 0) covers the filter; the attempts test is applied on the
	// Pending set after that index scan (job_queue has no index on attempts and
	// this change adds no migration). Grouping by job_type keeps the result to
	// one row per kind of work, so the aggregate never returns per-job rows.
	private async Task<List<RetryingJobType>> _FindRetryingJobTypesAsync(
		CancellationToken cancellationToken
	) {
		return await this._DbContext.JobQueue
			.Where(job =>
				job.Status == JobQueueStatus.Pending
				&& job.Attempts >= JobQueueDrainHealthCheck._RetryStormMinimumAttempts)
			.GroupBy(job => job.JobType)
			.Select(group => new RetryingJobType(
				group.Key,
				group.Count(),
				group.Max(job => job.Attempts)
			))
			.ToListAsync(cancellationToken);
	}

	private HealthCheckResult _RefuseForUnclaimedJobs(
		IReadOnlyList<StalledJob> staleJobs,
		DateTime now
	) {
		var oldest = staleJobs[0];
		var oldestAge = now - oldest.NextAttemptAt;
		var sampleTypes = string.Join(
			", ",
			staleJobs.Take(3).Select(job => job.JobType)
		);

		if (
			this._LogGate.ShouldLog(
				HealthCheckMessages.JobQueueDrainRegistrationName,
				HealthStatus.Unhealthy,
				"stalled_jobs",
				DateTimeOffset.UtcNow
			)
		) {
			this._Logger.LogWarning(
				"Health check {HealthCheck} is unhealthy: {FailureReason}. "
					+ "{StalledJobCount} due background job(s) waited past the "
					+ "{StallThresholdSeconds}s threshold. Sample types: {SampleJobTypes}. "
					+ "The oldest waited {OldestJobAgeSeconds}s. Start the worker to "
					+ "resume sending scheduled publications.",
				HealthCheckMessages.PublicationDeliveryName,
				"stalled_jobs",
				staleJobs.Count,
				(int)this._StallThreshold.TotalSeconds,
				sampleTypes,
				(int)oldestAge.TotalSeconds
			);
		}

		return HealthCheckResult.Unhealthy(
			HealthCheckMessages.ScheduledPublicationsNotBeingSent,
			data: new Dictionary<string, object> {
				// Operational fields are still carried on the result for any
				// internal consumer that resolves the health check directly
				// (not via the public endpoint). The PUBLIC JSON writer does
				// not serialize these — see HealthResponseWriter.
				["stalledJobCount"] = staleJobs.Count,
				["oldestJobType"] = oldest.JobType,
				["oldestJobAgeSeconds"] = (int)oldestAge.TotalSeconds,
				["stallThresholdSeconds"] = (int)this._StallThreshold.TotalSeconds,
			}
		);
	}

	// Issue #2036: the cause is a retry storm, not an absent worker, so the
	// sentence must never be the "not being sent" one. The scope comes from the
	// retried rows' job types: one publication job kind is a provider-level
	// outage described as such; one other kind or several kinds say exactly
	// which scope is failing without naming a job type or echoing last_error.
	private HealthCheckResult _RefuseForRetryStorm(
		IReadOnlyList<RetryingJobType> retryingJobTypes
	) {
		var retryingJobCount = retryingJobTypes.Sum(group => group.RetryingCount);
		var highestAttempts = retryingJobTypes.Max(group => group.HighestAttempts);
		var sampleTypes = string.Join(
			", ",
			retryingJobTypes.Take(3).Select(group => group.JobType)
		);

		if (
			this._LogGate.ShouldLog(
				HealthCheckMessages.JobQueueDrainRegistrationName,
				HealthStatus.Unhealthy,
				"retrying_jobs",
				DateTimeOffset.UtcNow
			)
		) {
			this._Logger.LogWarning(
				"Health check {HealthCheck} is unhealthy: {FailureReason}. "
					+ "{RetryingJobCount} background job(s) across {JobTypeCount} kind(s) "
					+ "of work failed at least {MinimumAttempts} time(s) and are waiting "
					+ "for another attempt (highest attempt count {HighestAttempts}). "
					+ "Sample types: {SampleJobTypes}. The queue is claimed and failing, "
					+ "not undrained: fix the failing kind of work instead of restarting "
					+ "the queue.",
				HealthCheckMessages.PublicationDeliveryName,
				"retrying_jobs",
				retryingJobCount,
				retryingJobTypes.Count,
				JobQueueDrainHealthCheck._RetryStormMinimumAttempts,
				highestAttempts,
				sampleTypes
			);
		}

		return HealthCheckResult.Unhealthy(
			JobQueueDrainHealthCheck._RetryStormDescription(retryingJobTypes),
			data: new Dictionary<string, object> {
				["retryingJobCount"] = retryingJobCount,
				["retryingJobTypeCount"] = retryingJobTypes.Count,
				["highestAttempts"] = highestAttempts,
			}
		);
	}

	private static string _RetryStormDescription(
		IReadOnlyList<RetryingJobType> retryingJobTypes
	) {
		if (retryingJobTypes.Count > 1) {
			return HealthCheckMessages.SeveralKindsOfBackgroundWorkFailingAndBeingRetried;
		}

		// The publication job is the one the drain surface exists for: a
		// provider outage that keeps one job type failing is said as such,
		// not as a missing drain.
		if (retryingJobTypes[0].JobType == PublishingJobs.PublishPublicationV1JobType) {
			return HealthCheckMessages.ScheduledPublicationsFailingAndBeingRetried;
		}

		return HealthCheckMessages.OneKindOfBackgroundWorkFailingAndBeingRetried;
	}

	private sealed record StalledJob(string JobType, DateTime NextAttemptAt);

	private sealed record RetryingJobType(string JobType, int RetryingCount, int HighestAttempts);
}
