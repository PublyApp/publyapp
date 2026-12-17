using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Jobs.Audit;

/// <summary>
/// Audit actions written by the Jobs module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class JobAuditActions {
	public static class Job {
		public static class DeadLetter {
			// A5 (#636): DLQ requeue + system_job_definitions dashboard mutations.
			public const string Requeued = "job.dead_letter.requeued";

			public static class Triage {
				// K-1 (#863): operator resolved a dead-letter row's external-state triage.
				public const string Resolved = "job.dead_letter.triage.resolved";
			}
		}

		public static class SystemJob {
			public const string Enabled = "job.system_job.enabled";
			public const string Disabled = "job.system_job.disabled";
			public const string CronUpdated = "job.system_job.cron_updated";
			public const string Triggered = "job.system_job.triggered";
		}
	}
}
