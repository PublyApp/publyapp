using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.Jobs.Entities;

/// <summary>
/// Append-only terminal record of a job that exhausted its attempts or failed
/// permanently. The engine copies the FULL envelope + lineage here (F16) — so a
/// server-side requeue can reproduce the original job faithfully — and hard-deletes
/// the queue row in the same fencing-conditioned transaction (design §4.2/§6). Never
/// soft-deleted, so it does NOT inherit <see cref="BaseAttributes"/>; timestamps are
/// database-generated (F11) except <see cref="EnqueuedAt"/>, which is copied data.
/// </summary>
public class JobDeadLetter : INoTenantEntity {
	/// <summary>
	/// Reserved <c>job_type</c> prefix for rows that record a MISSING-state integrity
	/// anomaly (#864/K-2): the future external-state machinery stamps anomaly rows as
	/// e.g. "jobs.missing.email-prepared-state.v1" (§4.5's resolution batch). The
	/// retention sweep exempts untriaged rows carrying this prefix from age deletion,
	/// and the monitor counts held ones for its dlq_untriaged_missing alert — so
	/// nothing outside the anomaly producers may use it.
	/// </summary>
	public const string MissingJobTypePrefix = "jobs.missing.";

	/// <summary>SQL LIKE pattern matching any missing-anomaly job type.</summary>
	public const string MissingJobTypeLikePattern = "jobs.missing.%";

	public Guid? Id { get; set; }

	// Lineage: the job_queue.id this row came from.
	public required Guid OriginalJobId { get; set; }

	// Versioned type, exactly as enqueued (F14) — a requeue of a no-longer-registered
	// version fails with a clear error instead of enqueueing an undispatchable job.
	public required string JobType { get; set; }

	public required string Payload { get; set; }

	// Envelope preserved for faithful requeue (F16).
	public int Priority { get; set; }

	public int MaxAttempts { get; set; }

	public string? IdempotencyKey { get; set; }

	// Provenance (F15).
	public Guid? TenantId { get; set; }

	public Guid? ActorUserId { get; set; }

	public string? CorrelationId { get; set; }

	// The original job_queue.created_at — copied data, not a now() stamp.
	public DateTime EnqueuedAt { get; set; }

	public int Attempts { get; set; }

	// Bounded + sanitized (F20).
	public string? LastError { get; set; }

	// Which worker exhausted it.
	public string? LockedBy { get; set; }

	// Requeue lineage (F16/C9, §4.2). IN: the prior DLQ row the job that produced
	// THIS row was requeued from — copied forward by FromJob, so re-dead-lettering a
	// requeued job preserves the chain back to the original failure, which
	// ix_job_dead_letter_requeued_from walks. OUT: the job_queue row a staff requeue
	// produced from this row, and when. Phase 4's RequeueDeadLetterAsync is the sole
	// writer of the OUT pair; both are NULL until it runs.
	public Guid? RequeuedFromDeadLetterId { get; set; }

	public Guid? RequeuedAsJobId { get; set; }

	public DateTime? RequeuedAt { get; set; }

	// Explicit operator acknowledgement that someone LOOKED at this row (#864/K-2).
	// All three stay NULL until a staff surface stamps them (#636, Phase 4 — there is
	// deliberately no writer before that surface exists). "Triaged" means
	// TriagedAt IS NOT NULL: an untriaged missing-anomaly row is NEVER eligible for
	// retention deletion, no matter how old, so an integrity anomaly cannot age out
	// of existence and silently clear its own alert. TriagedBy is free text for now:
	// no actor can honestly fill a users FK before #636 defines the acting identity.
	public DateTime? TriagedAt { get; set; }

	public string? TriagedBy { get; set; }

	public string? TriageNote { get; set; }

	// DB-generated defaults (F11): no C# initializers.
	public DateTime FailedAt { get; set; }

	public DateTime CreatedAt { get; set; }

	// External-side-effect triage state (jobs-infra design §5.1; K-1 / issue #863).
	// 0 None is the backfill default for existing rows and keeps them retention-
	// eligible; the engine never writes this column today — only evidence-table
	// writers (operator triage endpoint now, sweep batches later) do.
	public int ExternalStateStatus { get; set; }

	// Classification bounds: when a status other than None/NeverPrepared is stamped,
	// these carry the window over which prepared effects were believed to exist.
	public DateTime? ExternalStatePreparedAt { get; set; }

	public DateTime? ExternalStateExpiresAt { get; set; }

	public DateTime? ExternalStateExpiredAt { get; set; }

	public static JobDeadLetter FromJob(JobQueueItem job, int attempts, string? lastError) {
		if (job.Id is null) {
			throw new InvalidOperationException(
				"Cannot dead-letter a JobQueueItem that has not been persisted (Id is null)."
			);
		}

		return new JobDeadLetter {
			OriginalJobId = job.Id.Value,
			JobType = job.JobType,
			Payload = job.Payload,
			Priority = job.Priority,
			MaxAttempts = job.MaxAttempts,
			IdempotencyKey = job.IdempotencyKey,
			TenantId = job.TenantId,
			ActorUserId = job.ActorUserId,
			CorrelationId = job.CorrelationId,
			EnqueuedAt = job.CreatedAt,
			Attempts = attempts,
			LastError = lastError,
			LockedBy = job.LockedBy,
			// Carry the chain forward (§4.2, C9): if this job was itself a requeue of
			// an earlier DLQ row, the new terminal record must still point back at it
			// — otherwise the lineage ends at whichever failure happened to be last.
			RequeuedFromDeadLetterId = job.RequeuedFromDeadLetterId
		};
	}
}
