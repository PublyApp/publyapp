using Microsoft.EntityFrameworkCore;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Uploads.Audit;
using PublyApp.Api.Modules.Uploads.Entities;

namespace PublyApp.Api.Modules.Uploads.Jobs;

/// <summary>
/// Recurring system job (#807 F6) that reclaims orphaned upload blobs and releases
/// their bytes from the durable budgets — the deleter the lifecycle docs promise.
/// Without it <c>committed_bytes</c> is monotonic: every replaced logo or avatar
/// permanently inflates both budget scopes, and a lowered
/// <c>UPLOAD_GLOBAL_MAX_BYTES</c>/<c>UPLOAD_PER_STAFF_MAX_BYTES</c> ceiling could
/// never recover. This handler is the ONLY path that decreases
/// <c>committed_bytes</c> (asserted by <c>UploadBudgetAccountingInvariantSpec</c>)
/// and the ONLY writer of the <see cref="UploadAssetState.Deleted"/> transition.
///
/// Two candidate classes, swept in bounded batches:
/// - **Orphaned** rows past their grace window (<c>delete_not_before</c> =
///   release time + <c>UPLOAD_ORPHAN_GRACE_DAYS</c>, stamped by the reference
///   service's release-to-zero transition): blob removed via
///   <see cref="IFileStorage"/>, then the row flipped to <see cref="UploadAssetState.Deleted"/>
///   and its bytes subtracted from global + per-creator <c>committed_bytes</c> in the
///   SAME statement, so accounting can never drift from the table. The row itself is
///   kept (soft history, freed from the live-path index) exactly like every other
///   repo entity's delete convention.
/// - **Stale Reserved** rows (<c>updated_at</c> older than
///   <c>UPLOAD_STALE_RESERVATION_TTL_MINUTES</c>): a writer whose admission
///   transaction committed but whose process died before resolving the admission
///   scope. Its bytes are still held in <c>reserved_bytes</c>; the row is hard-deleted
///   and the reservation released on both scopes in the same statement — the same
///   end state as a rollback on the failure path.
/// - **Stored orphans past the retention TTL** (<c>UPLOAD_STORED_ORPHAN_TTL_MINUTES</c>,
///   default one day): rows the admission scope's fail-soft path kept FULLY
///   ACCOUNTED because a blob MAY exist (state remains <see cref="UploadAssetState.Stored"/>,
///   zero references, no deletion horizon). Once the TTL passes they are claimed
///   (Orphaned) and a confirmed blob removal reclaims their committed bytes; a
///   surviving blob leaves them accounted (Orphaned) with the retry backoff — the last unbounded-growth path, closed.
///
/// Safety contract:
/// - The mutating statement restates every eligibility condition INSIDE the row
///   lock — including <c>reference_count = 0</c>: the final zero-reference recheck
///   under the tuple lock that closes the release/acquire race (an acquire
///   committing between the candidate scan and the reclaim serialises behind the
///   lock, sees a non-Orphaned/non-zero row, and reclaims nothing).
/// - Stored candidates are CLAIMED first (Stored to Orphaned, horizon = now, same
///   eligibility recheck) in one statement BEFORE any blob is deleted: an acquire
///   only accepts Stored/Referenced rows, so a late acquire fails cleanly instead
///   of reviving a row whose blob is going away.
/// - Each reclaim batch is ONE self-contained auto-commit statement: an
///   at-least-once re-run is provably harmless because a Deleted/deleted row
///   cannot match again (F13 idempotency), and each pass acts only on rows still
///   in their eligible state.
/// - A blob removal failure bumps the row's <c>updated_at</c>, pushing it out of
///   the scan window for a retry backoff, so one stuck blob can never starve the
///   candidates queued behind it — and the database never loses accounting for
///   bytes still on disk.
/// - Never logs secrets; failures carry their cause in plain words (owner
///   transparency rule).
/// </summary>
public sealed class UploadOrphanReclaimerHandler : IJobHandler {
	// Stable dispatch key == the system_job_definitions.job_key the cron trigger
	// enqueues (EnqueueSystemJobJob sets job_queue.job_type = job_key). Kept in one
	// place so the seeder and the handler can never drift.
	public const string JobKey = "upload-orphan-reclaim";

	// Rows scanned / reclaimed per statement. Bounded like every retention sweep: a
	// large backlog must never hold locks or bloat WAL in one unbounded statement.
	private const int _BatchSize = 200;

	// Hard stop for one run's drain loop (200 x 200 = 40 000 rows): the drain is
	// bounded even if a scan keeps coming back full.
	private const int _MaxBatchesPerRun = 200;

	// After a failed blob removal the row's updated_at is bumped, hiding it from
	// the scan for this long — a retry backoff so a persistently stuck blob cannot
	// sit at the head of the delete_not_before ordering and starve the rest.
	private const int _BlobFailureRetryBackoffMinutes = 5;

	// The candidate scan ignores rows touched more recently than this. A row only
	// ever becomes eligible after the full grace period (its updated_at predates
	// delete_not_before), so the backoff can never delay a legitimate first
	// attempt — it only spaces out retries after observed failures.
	private const int _ScanMinAgeMinutes = UploadOrphanReclaimerHandler._BlobFailureRetryBackoffMinutes;

	private readonly AppDbContext _DbContext;
	private readonly IFileStorage _FileStorage;
	private readonly IAuditLogService _AuditLogService;
	private readonly ILogger<UploadOrphanReclaimerHandler> _Logger;

	public UploadOrphanReclaimerHandler(
		AppDbContext dbContext,
		IFileStorage fileStorage,
		IAuditLogService auditLogService,
		ILogger<UploadOrphanReclaimerHandler> logger
	) {
		this._DbContext = dbContext;
		this._FileStorage = fileStorage;
		this._AuditLogService = auditLogService;
		this._Logger = logger;
	}

	public string JobType {
		get { return UploadOrphanReclaimerHandler.JobKey; }
	}

	public async Task<JobOutcome> HandleAsync(
		JobContext context,
		CancellationToken cancellationToken
	) {
		var totalOrphansDeleted = 0;
		var totalStaleReservationsReleased = 0;
		int scanned;
		int staleReleased;
		var batches = 0;

		// Drain while a class fills its batch. A scanned row is always either
		// reclaimed, backed off (blob failure or drifted budget: updated_at bump
		// hides it from the next scan) or no longer a candidate, so a full scan
		// full of stuck rows does not stop the sweep: the next scan reaches the
		// healthy rows behind them. The batch cap is the hard stop against a
		// pathological loop.
		do {
			cancellationToken.ThrowIfCancellationRequested();
			int orphansDeleted;
			(scanned, orphansDeleted, staleReleased) =
				await this._ReclaimBatchAsync(cancellationToken);
			totalOrphansDeleted += orphansDeleted;
			totalStaleReservationsReleased += staleReleased;
			batches += 1;
		} while ((scanned == UploadOrphanReclaimerHandler._BatchSize || staleReleased == UploadOrphanReclaimerHandler._BatchSize)
			&& batches < UploadOrphanReclaimerHandler._MaxBatchesPerRun);

		if ((totalOrphansDeleted > 0 || totalStaleReservationsReleased > 0)
			&& this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"upload-orphan-reclaim reclaimed {OrphanCount} orphaned asset(s) "
				+ "and released {StaleCount} stale reservation(s)",
				totalOrphansDeleted,
				totalStaleReservationsReleased
			);
		}

		return JobOutcome.Succeeded;
	}

	/// <summary>
	/// One bounded sweep over both candidate classes. The candidate scan takes
	/// SKIP LOCKED locks so two sweeps never fight over a row; the batch release is
	/// one auto-commit statement that locks its rows (consistent id order) and the
	/// budget rows (admission order), and applies row deletion + budget release
	/// atomically — the bytes follow the row, never a pre-read snapshot.
	/// </summary>
	private async Task<(int Scanned, int OrphansDeleted, int StaleReleased)> _ReclaimBatchAsync(
		CancellationToken cancellationToken
	) {
		var staleTtlMinutes = AppEnvironment.Instance.UPLOAD_STALE_RESERVATION_TTL_MINUTES;
		var storedOrphanTtlMinutes = AppEnvironment.Instance.UPLOAD_STORED_ORPHAN_TTL_MINUTES;

		// ── Orphaned blobs past the grace window ────────────────────────────
		// The reference service's release-to-zero transition stamps
		// delete_not_before = NOW() + UPLOAD_ORPHAN_GRACE_DAYS, so "past the
		// grace window" means precisely that timestamp has passed.
		// Candidate scan WITHOUT holding locks across the blob round-trip: the
		// mutating statement below re-checks everything under the tuple lock, so
		// a racy read here can only cause a harmless skip, never a wrong delete
		// or wrong accounting.
		var candidates = await this._DbContext.Database
			.SqlQuery<ReclaimCandidate>($"""
				SELECT id AS "Id",
					relative_path AS "RelativePath",
					size_bytes AS "SizeBytes",
					created_by_user_id AS "CreatedByUserId"
				FROM upload_assets
				WHERE id IN (
					SELECT id FROM upload_assets
					WHERE is_deleted = false
						AND (
							(state = {(int)UploadAssetState.Orphaned}
								AND reference_count = 0
								AND delete_not_before IS NOT NULL
								AND delete_not_before <= now()
								AND updated_at < now() - make_interval(mins => {UploadOrphanReclaimerHandler._ScanMinAgeMinutes}))
							OR (state = {(int)UploadAssetState.Stored}
								AND reference_count = 0
								AND delete_not_before IS NULL
								AND updated_at < now()
									- make_interval(mins => {storedOrphanTtlMinutes}))
						)
					ORDER BY delete_not_before, id
					LIMIT {UploadOrphanReclaimerHandler._BatchSize}
					FOR UPDATE SKIP LOCKED
				)
				""")
			.ToListAsync(cancellationToken);

		// Claim first: Stored candidates become Orphaned (horizon = now) under the
		// eligibility recheck, so a late acquire (which only accepts Stored or
		// Referenced) can no longer revive a row whose blob is about to go away.
		// Candidates that lost the race (acquired meanwhile) are dropped here.
		var claimedIds = await this._ClaimCandidatesAsync(
			candidates, storedOrphanTtlMinutes, cancellationToken
		);

		// Blob next, per claimed candidate (a failure only postpones that row), then
		// ONE statement releases the committed bytes of every row whose blob is gone.
		var removed = new List<ReclaimCandidate>(candidates.Count);
		foreach (var candidate in candidates) {
			cancellationToken.ThrowIfCancellationRequested();
			if (!claimedIds.Contains(candidate.Id)) {
				continue;
			}
			if (await this._TryRemoveBlobAsync(candidate)) {
				removed.Add(candidate);
			}
		}

		var orphansDeleted = 0;
		if (removed.Count > 0) {
			// The release fills deletedIds as it goes, so the audit trail still covers
			// every row already released when a later row of the fallback is
			// interrupted (transient error, cancellation).
			var deletedIds = new HashSet<Guid>();
			try {
				await this._ReleaseOrphansAsync(removed, deletedIds, cancellationToken);
			} finally {
				foreach (var candidate in removed) {
					if (!deletedIds.Contains(candidate.Id)) {
						continue;
					}
					orphansDeleted += 1;
					await this._WriteAuditQuietlyAsync(candidate, CancellationToken.None);
				}
			}
		}

		var staleReleased = await this._ReleaseStaleReservationsAsync(
			staleTtlMinutes, cancellationToken
		);

		return (candidates.Count, orphansDeleted, staleReleased);
	}

	// ── Stale Reserved rows past the TTL ────────────────────────────────
	// updated_at is stamped by the base mapping on every write; a Reserved row
	// untouched longer than the TTL belongs to a writer that died before
	// resolving its admission scope. Its bytes sit in reserved_bytes: delete
	// the row and give them back on both scopes in the SAME statement. A live
	// writer holding the row blocks this statement until it commits/rolls back —
	// and if it commits, the row is no longer Reserved and matches nothing.
	// The budget half is the shared BudgetReleaseCtes builder (sum per budget
	// row, locks in the admission order: global first, then creators by key).
	private async Task<int> _ReleaseStaleReservationsAsync(
		int staleTtlMinutes,
		CancellationToken cancellationToken
	) {
		return await this._DbContext.Database.ExecuteSqlRawAsync(
			UploadOrphanReclaimerHandler.StaleReleaseSql(),
			[
				(int)UploadAssetState.Reserved,
				staleTtlMinutes,
				UploadOrphanReclaimerHandler._BatchSize,
			],
			cancellationToken
		);
	}

	internal static string StaleReleaseSql() {
		return "WITH "
			+ UploadOrphanReclaimerHandler._StaleReservationsSourceSql()
			+ ", "
			+ UploadOrphanReclaimerHandler.BudgetReleaseCtes(ReleaseSource.Stale, BudgetColumn.ReservedBytes)
			+ " DELETE FROM upload_assets a USING stale s WHERE a.id = s.id";
	}

	// The ONLY statement here that spells SKIP LOCKED, kept in a method that
	// assembles nothing at runtime (the SKIP LOCKED inventory forbids runtime
	// string assembly next to the clause). Parameters: {0} Reserved state,
	// {1} stale TTL minutes, {2} batch size.
	private static string _StaleReservationsSourceSql() {
		return """
			stale AS (
				SELECT id, size_bytes, created_by_user_id::text AS creator_key
				FROM upload_assets
				WHERE is_deleted = false
					AND state = {0}
					AND updated_at < now() - make_interval(mins => {1})
				LIMIT {2}
				FOR UPDATE SKIP LOCKED
			)
			""";
	}

	/// <summary>
	/// The ONE definition of the budget half of every release statement (the
	/// invariant behind #2727 and #2731). Aggregate-then-apply: the bytes of
	/// <paramref name="source"/> (columns <c>size_bytes</c>,
	/// <c>creator_key</c>) are SUMmed per budget row (global, then GROUP BY
	/// creator) so several rows of one creator release ALL their bytes, and the
	/// budget rows are locked in the admission order (global row first, then
	/// creator rows by key) so a release can never deadlock against an admission
	/// taking the same rows. Returns three CTEs (<c>released</c>, <c>locked</c>,
	/// <c>budget_release</c>) without a leading comma. Both arguments are
	/// enums mapped to constant SQL names, never user input.
	/// </summary>
	internal static string BudgetReleaseCtes(ReleaseSource source, BudgetColumn column) {
		var sourceCte = source == ReleaseSource.Stale ? "stale" : "target";
		var budgetColumn = column == BudgetColumn.ReservedBytes ? "reserved_bytes" : "committed_bytes";
		var global = (int)UploadBudgetScope.Global;
		var creator = (int)UploadBudgetScope.CreatorUser;
		return $"""
			released AS (
				SELECT {global} AS scope_kind,
					NULL::text AS scope_key,
					SUM(size_bytes) AS bytes
				FROM {sourceCte}
				HAVING COUNT(*) > 0
				UNION ALL
				SELECT {creator},
					creator_key,
					SUM(size_bytes)
				FROM {sourceCte}
				GROUP BY creator_key
			), locked AS (
				SELECT b.id, r.bytes
				FROM upload_budgets b
				JOIN released r
					ON r.scope_kind = b.scope_kind
					AND r.scope_key IS NOT DISTINCT FROM b.scope_key
				ORDER BY (b.scope_kind = {global}) DESC, b.scope_key
				FOR UPDATE OF b
			), budget_release AS (
				UPDATE upload_budgets b
				SET {budgetColumn} = b.{budgetColumn} - l.bytes
				FROM locked l
				WHERE b.id = l.id
			)
			""";
	}

	// Blob first: if removal fails the row survives untouched (plus a backoff
	// bump) and stays eligible for a later pass — the database never loses
	// accounting for bytes still on disk. A missing file counts as removed (the
	// blob may already be gone); DeleteAsync reports false only when the file
	// SURVIVES deletion.
	private async Task<bool> _TryRemoveBlobAsync(ReclaimCandidate candidate) {
		try {
			var removed = await this._FileStorage.DeleteAsync(candidate.RelativePath);
			if (removed) {
				return true;
			}
			await this._BackOffCandidateAsync(candidate);
			if (this._Logger.IsEnabled(LogLevel.Warning)) {
				this._Logger.LogWarning(
					"upload-orphan-reclaim postponed reclaiming one orphaned asset "
					+ "because its blob is still present after deletion was "
					+ "attempted; the row stays accounted and retries after the "
					+ "backoff window"
				);
			}
			return false;
		} catch (Exception exception) {
			await this._BackOffCandidateAsync(candidate);
			if (this._Logger.IsEnabled(LogLevel.Warning)) {
				this._Logger.LogWarning(
					exception,
					"upload-orphan-reclaim postponed reclaiming one orphaned asset "
					+ "because its blob could not be deleted from storage; the row "
					+ "stays accounted and retries after the backoff window"
				);
			}
			return false;
		}
	}

	private async Task _BackOffCandidateAsync(ReclaimCandidate candidate) {
		try {
			await this._DbContext.Database.ExecuteSqlAsync(
				$"""
				UPDATE upload_assets
				SET updated_at = NOW()
				WHERE id = {candidate.Id}
					AND is_deleted = false
					AND state IN ({(int)UploadAssetState.Orphaned}, {(int)UploadAssetState.Stored})
				""",
				CancellationToken.None
			);
		} catch {
			// Best-effort scheduling hint only; worst case the row is rescanned
			// and the blob failure is observed again next pass.
		}
	}

	// The claim: flips every still-unreferenced Stored candidate to Orphaned
	// (horizon = now) BEFORE its blob is touched, under the same eligibility
	// recheck, and returns the ids that are now safe to reclaim (just claimed, or
	// already Orphaned and past their horizon). A concurrent acquire serialises
	// behind the row lock and then fails against Orphaned.
	private async Task<HashSet<Guid>> _ClaimCandidatesAsync(
		IReadOnlyList<ReclaimCandidate> candidates,
		int storedOrphanTtlMinutes,
		CancellationToken cancellationToken
	) {
		if (candidates.Count == 0) {
			return [];
		}
		var ids = candidates.Select(candidate => candidate.Id).ToArray();
		var claimed = await this._DbContext.Database.SqlQueryRaw<Guid>(
			"""
			WITH claimed AS (
				UPDATE upload_assets
				SET state = {1},
					delete_not_before = now(),
					updated_at = now()
				WHERE id = ANY({0})
					AND is_deleted = false
					AND state = {2}
					AND reference_count = 0
					AND delete_not_before IS NULL
					AND updated_at < now() - make_interval(mins => {3})
				RETURNING id
			)
			SELECT id AS "Value" FROM claimed
			UNION
			SELECT id FROM upload_assets
			WHERE id = ANY({0})
				AND is_deleted = false
				AND state = {1}
				AND reference_count = 0
				AND delete_not_before IS NOT NULL
				AND delete_not_before <= now()
			""",
			[
				ids,
				(int)UploadAssetState.Orphaned,
				(int)UploadAssetState.Stored,
				storedOrphanTtlMinutes,
			]
		).ToListAsync(cancellationToken);
		return claimed.ToHashSet();
	}

	// Batch release with the fallback for a drifted budget. The healthy path is
	// ONE statement for the whole batch; if it is refused by the accounting check
	// constraint (23514: a budget row would go below zero, i.e. the stored
	// numbers already drifted), the batch falls back to one statement per row so
	// the healthy rows still progress. A row refused again stays Orphaned and
	// fully accounted (its blob is gone) but is BACKED OFF like a blob failure:
	// its updated_at bump moves it out of the scan window, so drifted rows can
	// never sit at the head of the scan and starve the healthy orphans behind
	// them. Clamping at zero would hide the drift and break the invariant
	// "committed_bytes == sum of live rows", so it is deliberately NOT done.
	// ONE aggregated warning per batch, never one per row.
	private async Task _ReleaseOrphansAsync(
		IReadOnlyList<ReclaimCandidate> removed,
		HashSet<Guid> deleted,
		CancellationToken cancellationToken
	) {
		try {
			deleted.UnionWith(
				await this._MarkOrphansDeletedAndReleaseCommittedBytesAsync(
					removed, cancellationToken
				)
			);
			return;
		} catch (Exception exception) when (UploadOrphanReclaimerHandler._IsCheckViolation(exception)) {
			// Fall through to the per-row retry below.
		}

		var refused = 0;
		foreach (var candidate in removed) {
			cancellationToken.ThrowIfCancellationRequested();
			try {
				deleted.UnionWith(
					await this._MarkOrphansDeletedAndReleaseCommittedBytesAsync(
						[candidate], cancellationToken
					)
				);
			} catch (Exception exception) when (UploadOrphanReclaimerHandler._IsCheckViolation(exception)) {
				refused += 1;
				await this._BackOffCandidateAsync(candidate);
			}
		}

		if (this._Logger.IsEnabled(LogLevel.Warning)) {
			this._Logger.LogWarning(
				"upload-orphan-reclaim: a budget row would go negative (its stored numbers "
				+ "drifted). The batch was retried one asset at a time: {ReleasedCount} "
				+ "released, {StuckCount} left accounted (blob already gone, backed off and "
				+ "retried later; the drifted budget needs an operator)",
				deleted.Count,
				refused
			);
		}
	}

	private static bool _IsCheckViolation(Exception exception) {
		for (var current = exception; current is not null; current = current.InnerException) {
			if (current is PostgresException { SqlState: PostgresErrorCodes.CheckViolation }) {
				return true;
			}
		}
		return false;
	}

	internal static string OrphanReleaseSql() {
		return """
			WITH target AS (
				SELECT id, size_bytes, created_by_user_id::text AS creator_key
				FROM upload_assets
				WHERE id = ANY({0})
					AND is_deleted = false
					AND reference_count = 0
					AND state = {1}
					AND delete_not_before IS NOT NULL
					AND delete_not_before <= now()
				ORDER BY id
				FOR UPDATE
			),
			"""
			+ UploadOrphanReclaimerHandler.BudgetReleaseCtes(ReleaseSource.Target, BudgetColumn.CommittedBytes)
			+ """

			UPDATE upload_assets a
			SET state = {2},
				updated_at = NOW()
			FROM target t
			WHERE a.id = t.id
			RETURNING a.id AS "Value"
			""";
	}

	// The atomic reclaim: one statement locks the claimed rows, RESTATES every
	// eligibility condition (Orphaned, zero references, past the horizon — the
	// final TOCTOU recheck), subtracts the bytes from BOTH committed budgets via
	// the shared BudgetReleaseCtes builder, and flips the rows to Deleted. All or
	// nothing per statement. Returns the ids this call actually transitioned.
	private async Task<HashSet<Guid>> _MarkOrphansDeletedAndReleaseCommittedBytesAsync(
		IReadOnlyList<ReclaimCandidate> candidates,
		CancellationToken cancellationToken
	) {
		var ids = candidates.Select(candidate => candidate.Id).ToArray();
		var deleted = await this._DbContext.Database.SqlQueryRaw<Guid>(
			UploadOrphanReclaimerHandler.OrphanReleaseSql(),
			[ids, (int)UploadAssetState.Orphaned, (int)UploadAssetState.Deleted]
		).ToListAsync(cancellationToken);
		return deleted.ToHashSet();
	}

	// History for the operator (owner transparency rule): the blob is physically
	// gone, so the audit trail is the durable record of what was reclaimed and
	// why. Best-effort: an audit failure must never fail the sweep — the database
	// accounting above is authoritative and already committed.
	private async Task _WriteAuditQuietlyAsync(
		ReclaimCandidate candidate,
		CancellationToken cancellationToken
	) {
		try {
			await this._AuditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: candidate.CreatedByUserId,
					Action: UploadAuditActions.Upload.Asset.Deleted,
					TargetId: null,
					Details: new {
						Path = candidate.RelativePath,
						SizeBytes = candidate.SizeBytes,
						Cause = "orphaned with zero references past the grace period; "
							+ "blob physically deleted and committed bytes released by "
							+ UploadOrphanReclaimerHandler.JobKey,
					}
				),
				cancellationToken
			);
		} catch (Exception exception) {
			if (this._Logger.IsEnabled(LogLevel.Warning)) {
				this._Logger.LogWarning(
					exception,
					"upload-orphan-reclaim could not write the audit entry for one "
					+ "reclaimed asset; the reclaim itself is already committed"
				);
			}
		}
	}

	/// <summary>Source CTE of a release statement (rows whose bytes are released).</summary>
	internal enum ReleaseSource {
		Stale,
		Target,
	}

	/// <summary>Which budget counter a release statement decrements.</summary>
	internal enum BudgetColumn {
		ReservedBytes,
		CommittedBytes,
	}

	/// <summary>Projection for the candidate scan (not an entity).</summary>
	private sealed class ReclaimCandidate {
		public Guid Id { get; set; }
		public string RelativePath { get; set; } = string.Empty;
		public long SizeBytes { get; set; }
		public Guid CreatedByUserId { get; set; }
	}
}
