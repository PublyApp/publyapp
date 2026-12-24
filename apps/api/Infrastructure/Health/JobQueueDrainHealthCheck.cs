using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Publishing.Entities;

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

			if (staleJobs.Count == 0) {
				// A fail-fast worker leaves no due job: the publication rows keep the outcome.
				var duePublications = await this._DuePublicationsQuery(now)
					.SingleOrDefaultAsync(cancellationToken);
				if (duePublications is { Sent: false, Unsent: >= 2 }) {
					return this._RefuseForUndeliveredPublications(duePublications.Unsent);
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
			}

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

	// Undelivered: Scheduled/InProgress, or Failed/Paused on RetryLater/NeedsReview; a
	// reconnect, a content refusal or an unsupported network is not a delivery outage.
	private IQueryable<DuePublicationSignal> _DuePublicationsQuery(DateTime now) {
		var since = now.AddHours(-1);
		var cutoff = now - this._StallThreshold;
		// Platform-wide read: this check has no tenant, so the named tenant filter is off.
		var due = this._DbContext.Publication
			.IgnoreQueryFilters([AppDbContext.TenantFilterName])
			.Where(publication =>
				!publication.IsDeleted
				&& publication.ScheduledAtUtc >= since
				&& publication.ScheduledAtUtc <= cutoff);

		// Two status-filtered branches, so the (status, scheduled_at) index serves the range.
		var sent = due
			.Where(publication => publication.Status == PublicationStatus.Published)
			.Select(_ => new { Sent = 1, Unsent = 0 });
		var unsent = due
			.Where(publication =>
				publication.Status == PublicationStatus.Scheduled
				|| publication.Status == PublicationStatus.InProgress
				|| ((publication.Status == PublicationStatus.Failed
						|| publication.Status == PublicationStatus.Paused)
					&& (publication.FailureCategory == PublicationFailureCategory.RetryLater
						|| publication.FailureCategory == PublicationFailureCategory.NeedsReview))
			)
			.Select(_ => new { Sent = 0, Unsent = 1 });
		return sent
			.Concat(unsent)
			.GroupBy(_ => 1)
			.Select(rows => new DuePublicationSignal(
				rows.Sum(row => row.Sent) > 0,
				rows.Sum(row => row.Unsent)
			));
	}

	private HealthCheckResult _RefuseForUndeliveredPublications(int unsentCount) {
		if (this._LogGate.ShouldLog(
			HealthCheckMessages.JobQueueDrainRegistrationName,
			HealthStatus.Unhealthy,
			"undelivered_publications",
			DateTimeOffset.UtcNow
		)) {
			this._Logger.LogWarning(
				"Health check {HealthCheck} is unhealthy: {FailureReason}. "
					+ "{UnsentPublicationCount} publication(s) due in the last hour were "
					+ "not sent and none of them was. Read the worker log and the provider.",
				HealthCheckMessages.PublicationDeliveryName,
				"undelivered_publications",
				unsentCount
			);
		}

		return HealthCheckResult.Unhealthy(
			HealthCheckMessages.ScheduledPublicationsCouldNotBeSent
		);
	}

	private sealed record DuePublicationSignal(bool Sent, int Unsent);

	private sealed record StalledJob(string JobType, DateTime NextAttemptAt);
}
