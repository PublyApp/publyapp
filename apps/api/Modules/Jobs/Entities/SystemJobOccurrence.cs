using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.Jobs.Entities;

/// <summary>
/// Durable identity for one scheduled system-job fire. The composite key survives
/// successful queue-row deletion, so scheduler retries and leader overlap cannot
/// enqueue the same scheduled instant twice.
/// </summary>
public class SystemJobOccurrence : INoTenantEntity {
	public required string JobKey { get; set; }

	public DateTime ScheduledFireAt { get; set; }

	public Guid? EnqueuedJobId { get; set; }

	public DateTime EnqueuedAt { get; set; }
}
