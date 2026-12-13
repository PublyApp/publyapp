using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.Tenants.Entities;

/// <summary>
/// One organisation lifecycle transition, append-only. A row records the
/// status the organisation moved to, so the sequence of rows for a tenant is
/// its history. Rows are written by the <c>tenants_record_status_history</c>
/// trigger in the same transaction as the status change itself (#2349):
/// every path — staff handlers, bulk actions, invitation acceptance, seeders —
/// is covered without each one remembering to write it.
/// </summary>
/// <remarks>
/// <c>tenant_id</c> deliberately carries no foreign key, like
/// <c>audit_logs.target_id</c>: this is a log keyed by an id, and hard deletes
/// write a terminal row through the trigger's DELETE arm instead of relying on
/// a cascade. The trade-off (a rewritten <c>tenants.id</c> mis-attributes past
/// rows) is recorded in
/// docs/records/2026-11-09-decision-tenant-status-history-trigger.md.
/// </remarks>
public class TenantStatusHistory : INoTenantEntity {
	public Guid Id { get; set; }

	public Guid TenantId { get; set; }

	public TenantLifecycleStatus Status { get; set; }

	/// <summary>
	/// When the transition happened (UTC), equal to <c>CreatedAt</c>. The
	/// migration's baseline row for a pre-existing tenant is dated at migration
	/// time, never at the tenant's creation: the past is not invented.
	/// </summary>
	public DateTime OccurredAt { get; set; }

	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// The status a <see cref="TenantStatusHistory"/> row moved the organisation
/// to. <see cref="Deleted"/> is not a <see cref="TenantStatus"/>: soft
/// deletion keeps the status column untouched, so the history table needs its
/// own terminal value to record the deletion transition.
/// </summary>
public enum TenantLifecycleStatus {
	Pending = 10,
	Active = 20,
	Suspended = 30,
	Deleted = 40,
}
