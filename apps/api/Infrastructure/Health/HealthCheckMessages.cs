using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// The sentences every health check shares, so ONE root cause reads the SAME
/// on every surface (issue #1716, review round 2): two checks reporting the
/// same problem with two wordings is the opposite of a transparent cause.
/// <para>
/// Issue #2037: every entry below is the PUBLIC surface. The
/// <c>/health/ready</c>, <c>/health</c>, and <c>/health/drain</c> endpoints are
/// unauthenticated and rate-limit exempt, so the wording has to be safe for an
/// attacker to read. Operational detail (job types, table names, environment
/// variables, deployment commands, counts, ages) belongs on the PROTECTED
/// logger the operator already tails — not in the JSON returned to anyone.
/// </para>
/// </summary>
public static class HealthCheckMessages {
	public const string DatabaseMigrationRegistrationName = "database_migrations";
	public const string JobQueueDrainRegistrationName = "job_queue_drain";

	public const string ApplicationReadinessName = "application readiness";
	public const string PublicationDeliveryName = "scheduled publication delivery";
	public const string GenericHealthName = "application health";

	public const string ApplicationReady =
		"The application is ready to serve traffic.";

	public const string ScheduledPublicationsBeingSent =
		"Scheduled publications are being sent.";

	public const string ScheduledPublicationsNotBeingSent =
		"Scheduled publications are not being sent.";

	/// <summary>
	/// Issue #2036: the queue is being claimed, but at least two rows of the
	/// publication job have already failed twice and are waiting for another
	/// attempt. This is NOT "no worker is draining" — the worker demonstrably
	/// runs and fails — so the sentence names the failure and the retries
	/// instead of an absence.
	/// </summary>
	public const string ScheduledPublicationsFailingAndBeingRetried =
		"Scheduled publications keep failing at their provider and are being retried.";

	public const string OneKindOfBackgroundWorkFailingAndBeingRetried =
		"One kind of background work keeps failing and is being retried.";

	public const string SeveralKindsOfBackgroundWorkFailingAndBeingRetried =
		"Several kinds of background work keep failing and are being retried.";

	public const string GenericHealthStatusUnavailable =
		"The application health status is unavailable.";

	/// <summary>
	/// The database cannot be reached (or its state cannot be read). Used by
	/// both database_migrations (readiness) and job_queue_drain (drain);
	/// identical wording means an operator never reads two sentences for one
	/// problem. Phrased as a product consequence — the application cannot
	/// read or write the database right now — without naming a host, an
	/// implementation, or the failure mode an attacker can probe.
	/// </summary>
	public const string DatabaseUnreachable =
		"The application cannot read or write the database right now.";

	public const string ApplicationNotReady =
		"The application is still completing startup and setup.";

	public const string PendingMigrationNextAction =
		"Run the pending migrations or wait for the migration job to complete.";

	/// <summary>
	/// Converts an internal registration and its health-check description to a
	/// deliberately small public vocabulary. Unknown registrations and unknown
	/// descriptions use the generic summary rather than falling back to data
	/// supplied by a health check.
	/// </summary>
	public static HealthCheckPublicSummary GetPublicSummary(
		string registrationName,
		HealthStatus status,
		string? description
	) {
		if (registrationName == HealthCheckMessages.DatabaseMigrationRegistrationName) {
			return HealthCheckMessages._MigrationSummary(status, description);
		}

		if (registrationName == HealthCheckMessages.JobQueueDrainRegistrationName) {
			return HealthCheckMessages._DrainSummary(status, description);
		}

		return HealthCheckMessages._UnknownSummary();
	}

	private static HealthCheckPublicSummary _MigrationSummary(
		HealthStatus status,
		string? description
	) {
		if (
			status == HealthStatus.Healthy
			&& description == HealthCheckMessages.ApplicationReady
		) {
			return new(
				HealthCheckMessages.ApplicationReadinessName,
				HealthCheckMessages.ApplicationReady
			);
		}

		if (
			status == HealthStatus.Unhealthy
			&& description == HealthCheckMessages.DatabaseUnreachable
		) {
			return new(
				HealthCheckMessages.ApplicationReadinessName,
				HealthCheckMessages.DatabaseUnreachable
			);
		}

		if (
			status == HealthStatus.Unhealthy
			&& description == HealthCheckMessages.ApplicationNotReady
		) {
			return new(
				HealthCheckMessages.ApplicationReadinessName,
				HealthCheckMessages.ApplicationNotReady
			);
		}

		return HealthCheckMessages._UnknownSummary();
	}

	private static HealthCheckPublicSummary _DrainSummary(
		HealthStatus status,
		string? description
	) {
		if (
			status == HealthStatus.Healthy
			&& description == HealthCheckMessages.ScheduledPublicationsBeingSent
		) {
			return new(
				HealthCheckMessages.PublicationDeliveryName,
				HealthCheckMessages.ScheduledPublicationsBeingSent
			);
		}

		if (
			status == HealthStatus.Unhealthy
			&& description == HealthCheckMessages.DatabaseUnreachable
		) {
			return new(
				HealthCheckMessages.PublicationDeliveryName,
				HealthCheckMessages.DatabaseUnreachable
			);
		}

		if (
			status == HealthStatus.Unhealthy
			&& description == HealthCheckMessages.ScheduledPublicationsNotBeingSent
		) {
			return new(
				HealthCheckMessages.PublicationDeliveryName,
				HealthCheckMessages.ScheduledPublicationsNotBeingSent
			);
		}

		// Issue #2036: the retry-storm verdict shares the public check name
		// (the product consequence is still publication delivery) and speaks
		// its own cause; the descriptions are product sentences, never the
		// job type or the stored error.
		if (
			status == HealthStatus.Unhealthy
			&& HealthCheckMessages._RetryStormDescription(description) is { } retryStormDescription
		) {
			return new(HealthCheckMessages.PublicationDeliveryName, retryStormDescription);
		}

		return HealthCheckMessages._UnknownSummary();
	}

	private static HealthCheckPublicSummary _UnknownSummary() {
		return new(
			HealthCheckMessages.GenericHealthName,
			HealthCheckMessages.GenericHealthStatusUnavailable
		);
	}

	private static string? _RetryStormDescription(string? description) {
		if (
			description is HealthCheckMessages.ScheduledPublicationsFailingAndBeingRetried
				or HealthCheckMessages.OneKindOfBackgroundWorkFailingAndBeingRetried
				or HealthCheckMessages.SeveralKindsOfBackgroundWorkFailingAndBeingRetried
		) {
			return description;
		}

		return null;
	}
}

public sealed record HealthCheckPublicSummary(string Name, string Description);
