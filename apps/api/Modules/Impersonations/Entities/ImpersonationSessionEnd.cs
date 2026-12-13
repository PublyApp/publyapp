using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.Impersonations.Entities;

public enum ImpersonationEndReason {
	// Ended before its expiry: explicit end or revoke-all.
	Revoked,
	// The session passed its expiry and was removed (swept, deleted at presentation, or cascaded with its user).
	Expired
}

/// <summary>
/// Durable "this impersonation session is over" marker (#1519). <c>sessions</c> rows are
/// hard-deleted (house rule: no soft-delete lifecycle on sessions; history lives in audit
/// logs), so once a row is gone a late end call could not tell "never existed" (404) from
/// "already ended" (AlreadyEnded). This tombstone is keyed by the impersonation session id
/// (no FK: the session row it describes no longer exists), written by the
/// <c>sessions_record_impersonation_end</c> AFTER DELETE trigger on every removal path (live
/// end, expiry sweep, deletion at presentation, revoke-all, user-delete cascade), and itself hard-deleted by the session-cleanup
/// sweep after a bounded retention window. It is NOT the audit trail
/// (<c>impersonation.ended</c> in <c>audit_logs</c> remains the record of who/why).
/// </summary>
public class ImpersonationSessionEnd : INoTenantEntity {
	public required Guid SessionId { get; set; }

	public required DateTime EndedAt { get; set; }

	public required ImpersonationEndReason Reason { get; set; }

	// DB-generated; the retention sweep scans by ended_at, not this.
	public DateTime CreatedAt { get; set; }
}
