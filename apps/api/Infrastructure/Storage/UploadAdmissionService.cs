using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Uploads.Entities;

namespace PublyApp.Api.Infrastructure.Storage;

public interface IUploadAdmissionService {
	/// <summary>
	/// Opens the admission transaction, atomically reserves <paramref name="bytes"/>
	/// against the durable global and per-creator budgets, and creates the asset row
	/// in <see cref="UploadAssetState.Reserved"/> — all BEFORE the caller opens the
	/// destination file. Dispose without committing rolls the whole reservation back.
	/// </summary>
	Task<UploadAdmissionScope> BeginReservationAsync(
		Guid staffUserId,
		long bytes,
		string purpose,
		CancellationToken cancellationToken = default
	);
}

public abstract record UploadAdmissionResult {
	private UploadAdmissionResult() { }

	public sealed record Accepted(UploadAsset Asset)
		: UploadAdmissionResult;

	/// <summary>
	/// Admission refused because a budget lacks headroom. Carries which scope was
	/// exhausted and the numbers needed for a transparent RFC 7807 cause (owner
	/// product rule: never a generic "something went wrong").
	/// </summary>
	public sealed record Rejected(
		UploadBudgetScope ExhaustedScope,
		long UsedBytes,
		long RequestedBytes,
		long MaxBytes
	) : UploadAdmissionResult {
		public long AvailableBytes {
			get { return this.MaxBytes - this.UsedBytes; }
		}

		/// <summary>
		/// Which budget ran out and by how much, in plain words (owner product rule: a
		/// transparent failure cause). Callers wrap it in their own "refused" sentence.
		/// </summary>
		public string DescribeShortfall() {
			var scopeName = this.ExhaustedScope switch {
				UploadBudgetScope.Global => "the shared storage budget",
				UploadBudgetScope.CreatorUser => "your personal storage budget",
				_ => throw new ArgumentOutOfRangeException(
					"rejected", this.ExhaustedScope, "Unhandled UploadBudgetScope"
				),
			};
			var humanAvailable = Rejected._FormatBytes(Math.Max(0, this.AvailableBytes));
			var humanRequested = Rejected._FormatBytes(this.RequestedBytes);
			return $"{scopeName} has {humanAvailable} free, "
				+ $"which is less than this file's {humanRequested}";
		}

		private static string _FormatBytes(long bytes) {
			if (bytes >= 1_000_000_000) {
				return $"{bytes / 1_000_000_000.0:0.#} GB";
			}
			if (bytes >= 1_000_000) {
				return $"{bytes / 1_000_000.0:0.#} MB";
			}
			if (bytes >= 1_000) {
				return $"{bytes / 1_000.0:0.#} kB";
			}
			return $"{bytes} B";
		}
	}
}

/// <summary>
/// One in-flight upload's hold on the durable budgets. The scope OWNS the database
/// transaction that reserved the bytes: the commit path finishes that transaction,
/// so Postgres keeps the budget rows locked until the reservation resolves and no
/// concurrent admission can slip past the numbers this request acted on.
/// Disposing without committing rolls everything back.
/// </summary>
public sealed class UploadAdmissionScope : IAsyncDisposable {
	private readonly AppDbContext _DbContext;
	private readonly UploadAdmissionService _Owner;

	internal bool CommitPending;

	internal UploadAdmissionScope(
		UploadAdmissionService owner,
		AppDbContext dbContext,
		IDbContextTransaction transaction,
		UploadAdmissionResult admission
	) {
		this._Owner = owner;
		this._DbContext = dbContext;
		this.Transaction = transaction;
		this.Admission = admission;
	}

	public IDbContextTransaction Transaction { get; }

	public UploadAdmissionResult Admission { get; }

	// The handler calls this once the blob is durably written and audited, BEFORE
	// CommitAsync: it stamps the intent so FailAsync keeps the bytes accounted for
	// when cleanup could not be confirmed (a blob may exist → Stored orphan).
	internal void MarkCommitPending() {
		this.CommitPending = true;
	}

	/// <summary>
	/// Reserved → Stored: flips the asset state, moves the bytes from reserved to
	/// committed on every applicable budget row, and commits the transaction. The
	/// blob exists durably at this point, so its bytes stay accounted for even
	/// though nothing references the asset yet.
	/// </summary>
	public async Task CommitAsync(CancellationToken cancellationToken = default) {
		if (this.Admission is not UploadAdmissionResult.Accepted accepted) {
			throw new InvalidOperationException(
				"Cannot commit an upload whose admission was rejected."
			);
		}
		if (!this.CommitPending || string.IsNullOrEmpty(accepted.Asset.RelativePath)) {
			throw new InvalidOperationException(
				"Cannot commit an upload before its blob write and path stamping."
			);
		}

		try {
			accepted.Asset.State = UploadAssetState.Stored;
			await this._DbContext.SaveChangesAsync(cancellationToken);
			var bytes = accepted.Asset.SizeBytes;
			await this._Owner.MoveReservedToCommittedAsync(
				UploadBudgetScope.Global, null, bytes, cancellationToken
			);
			await this._Owner.MoveReservedToCommittedAsync(
				UploadBudgetScope.CreatorUser, accepted.Asset.CreatedByUserId, bytes, cancellationToken
			);

			await this.Transaction.CommitAsync(cancellationToken);
		} catch {
			// A commit failure may leave the blob on disk with an unknown fate; keep
			// the bytes accounted for as a Stored orphan rather than releasing them.
			await this.FailAsync(releaseBudget: false, CancellationToken.None);
			throw;
		}
	}

	/// <summary>
	/// Failure path. <paramref name="releaseBudget"/> true (blob cleanup confirmed):
	/// roll back — the reservation vanishes and the bytes return to both budgets.
	/// False (a blob MAY still exist): flip the asset to Stored, MOVE reserved to
	/// committed, and commit — the bytes stay durably accounted for as an orphan
	/// rather than admitting storage this deployment cannot bound. Column invariant:
	/// a Reserved row's bytes live in reserved_bytes, a Stored row's in
	/// committed_bytes, whatever path led there. Safe to call
	/// more than once or after a dead transaction: rollback failures are swallowed.
	/// </summary>
	public async Task FailAsync(bool releaseBudget, CancellationToken cancellationToken = default) {
		if (releaseBudget || !this.CommitPending) {
			await this._RollbackQuietlyAsync();
			return;
		}

		try {
			if (this.Admission is not UploadAdmissionResult.Accepted accepted
				|| string.IsNullOrEmpty(accepted.Asset.RelativePath)) {
				await this._RollbackQuietlyAsync();
				return;
			}
			// The failure that led here may have left half-applied entity
			// mutations in the change tracker (e.g. an audit failure after the
			// handler stamped ContentType/RelativePath). Flush those unrelated
			// mutations, reattach the asset, and force a FULL update: the row
			// was originally inserted (inside this very transaction) with an
			// empty path, so the handler-stamped values must be written
			// explicitly rather than diffed against the post-Clear snapshot.
			var retainedBytes = accepted.Asset.SizeBytes;
			this._DbContext.ChangeTracker.Clear();
			var assetEntry = this._DbContext.UploadAsset.Attach(accepted.Asset);
			assetEntry.State = EntityState.Modified;
			accepted.Asset.State = UploadAssetState.Stored;
			await this._Owner.MoveReservedToCommittedAsync(
				UploadBudgetScope.Global, null, retainedBytes, cancellationToken
			);
			await this._Owner.MoveReservedToCommittedAsync(
				UploadBudgetScope.CreatorUser, accepted.Asset.CreatedByUserId,
				retainedBytes,
				cancellationToken
			);
			await this._DbContext.SaveChangesAsync(cancellationToken);
			await this.Transaction.CommitAsync(cancellationToken);
		} catch {
			await this._RollbackQuietlyAsync();
		}
	}

	/// <summary>
	/// The failure path of a blob write under this scope: stamp what a failed
	/// storage write attempted, try to delete the blob, then settle the reservation.
	/// A confirmed-cleanup failure releases the bytes back to every budget; an
	/// unconfirmed one keeps them accounted for via a Stored orphan row — never
	/// admitting more storage than this deployment can bound. The caller rethrows.
	/// </summary>
	/// <param name="logCleanupFailure">Logs a failed blob deletion (exception, blob path).</param>
	internal async Task AbortWriteAsync(
		Exception failure,
		IFileStorage fileStorage,
		Action<Exception, string> logCleanupFailure
	) {
		var asset = ((UploadAdmissionResult.Accepted)this.Admission).Asset;
		var cleanupConfirmed = failure is StorageWriteException {
			CleanupConfirmed: true
		};
		if (failure is StorageWriteException storageWriteException) {
			asset.RelativePath = storageWriteException.RelativePath;
			// A StorageWriteException means a destination write was ATTEMPTED: the
			// blob's fate is unknown until cleanup confirms otherwise. Stamp
			// commit-pending so FailAsync keeps the bytes accounted for (Stored
			// orphan) instead of rolling the reservation away while bytes may
			// still exist on disk.
			this.MarkCommitPending();
		}

		var attemptedPath = asset.RelativePath;
		if (!string.IsNullOrEmpty(attemptedPath) && !cleanupConfirmed) {
			try {
				cleanupConfirmed = await fileStorage.DeleteAsync(
					attemptedPath, CancellationToken.None
				);
			} catch (Exception cleanupException) {
				logCleanupFailure(cleanupException, attemptedPath);
			}
		}

		await this.FailAsync(releaseBudget: cleanupConfirmed, CancellationToken.None);
	}

	private async Task _RollbackQuietlyAsync() {
		try {
			await this.Transaction.RollbackAsync();
		} catch {
			// Already committed/rolled back or connection gone — nothing to do.
		}
	}

	public async ValueTask DisposeAsync() {
		try {
			if (this.Transaction is IDbContextTransaction owned) {
				await owned.RollbackAsync();
			}
		} catch {
			// Already committed/rolled back or connection gone — nothing to do.
		}
	}
}

/// <summary>
/// Durable upload byte admission accounting (#807 F1). Replaces phase 1's
/// process-local counter: budgets live in <c>upload_budgets</c>, reservations as
/// Reserved rows in <c>upload_assets</c>, and each admission opens ONE read-committed
/// database transaction whose conditional UPDATEs against the budget rows add bytes
/// only when headroom exists AT EXECUTION TIME on the locked tuple. Concurrent
/// admissions therefore serialise on the budget rows themselves — over-admission
/// is impossible by construction because there is no read-check-write window left
/// to race (the two-context spec proves it against real Postgres).
///
/// The global budget is always enforced. A creator budget row additionally caps
/// one staff user when present (seeded from UPLOAD_PER_STAFF_MAX_BYTES).
///
/// Fail-closed: a missing or unreadable budget row rejects admission instead of
/// admitting unbounded bytes.
/// </summary>
public sealed class UploadAdmissionService(AppDbContext dbContext) : IUploadAdmissionService {
	// Purpose bucket recorded on assets admitted through the generic staff
	// endpoint; snake_case wire value per the API contract naming split.
	public const string StaffUploadPurpose = "staff_upload";

	// Safety-net retry tuning (40001/40P01). Admissions normally queue on row
	// locks under READ COMMITTED and never abort; this retry only absorbs a
	// serialization failure or a deadlock victim (for example against the
	// orphaned committed-bytes release of the reclaimer, which does not follow
	// the admission lock order yet, #2731). Attempts stay
	// generous and the randomised exponential backoff stops losers retrying in
	// lockstep. History: with the former SERIALIZABLE isolation, CI run
	// 32936347299 exhausted 8 attempts on the 2-core runner (#1467), hence 12.
	private const int _RetryMaxAttempts = 12;
	private const int _RetryBackoffBaseMs = 10;
	private const int _RetryBackoffMaxShift = 6;
	private const int _RetryBackoffJitterMs = 40;
	private const int _RetryBackoffCeilingMs = 800;

	// Pessimistic locking, not optimistic retry (#2725). The admission transaction
	// is READ COMMITTED: its conditional UPDATEs take the budget tuple's row lock,
	// so concurrent admissions QUEUE on that lock and, once it frees, re-evaluate
	// the headroom predicate against the freshly committed row (Postgres
	// re-checks the WHERE on the updated version). Under SERIALIZABLE the snapshot
	// is fixed at the first statement, so every waiter that outlived a winner
	// aborted with 40001 and burned a retry; a burst wider than the retry budget
	// then failed spuriously. Admissions (and their commit/fail paths) always lock
	// the global row, then the creator row, so queued admissions cannot deadlock
	// each other. The reclaimer's stale-reservation release follows this order
	// (global, then creators by key, #2727). Its orphaned committed-bytes release
	// does NOT yet (one multi-row statement); a 40P01 against it is absorbed by
	// the safety-net retry below. Tracked in #2731.
	private const System.Data.IsolationLevel _AdmissionIsolation =
		System.Data.IsolationLevel.ReadCommitted;

	internal AppDbContext DbContext {
		get { return dbContext; }
	}

	public async Task<UploadAdmissionScope> BeginReservationAsync(
		Guid staffUserId,
		long bytes,
		string purpose,
		CancellationToken cancellationToken = default
	) {
		if (bytes <= 0) {
			throw new ArgumentOutOfRangeException(
				nameof(bytes),
				bytes,
				"Upload bytes must be positive."
			);
		}

		// Safety net: the READ COMMITTED admission queues on row locks, so 40001
		// should no longer occur and 40P01 only on a cycle with a writer that does
		// not follow the admission lock order (the reclaimer's orphaned
		// committed-bytes release, #2731). Should
		// either abort an attempt anyway, the loser must RETRY with fresh state,
		// never surface the failure to the caller
		// (a serialization failure is a scheduling event, not an admission
		// verdict). EF wraps provider errors raised by SaveChangesAsync in
		// DbUpdateException, so unwrap before matching the SQLSTATE.
		const int MaxAttempts = UploadAdmissionService._RetryMaxAttempts;
		for (var attempt = 0; ; attempt += 1) {
			try {
				return await this._BeginReservationAttemptAsync(
					staffUserId, bytes, purpose, cancellationToken
				);
			} catch (Exception exception)
				when (attempt < MaxAttempts
					&& UploadAdmissionService._IsRetryableSerializationFailure(exception)) {
				// The database aborted the attempt: dispose its (already
				// rollback-decided) transaction to free the connection, drop
				// any half-tracked entities, and start the next attempt clean.
				if (dbContext.Database.CurrentTransaction
					is IDbContextTransaction aborted) {
					try {
						await aborted.DisposeAsync();
					} catch {
						// Connection may already be broken — nothing to do.
					}
				}
				dbContext.ChangeTracker.Clear();

				// Randomised exponential backoff: concurrent losers must not
				// retry in lockstep, or they keep serialising into the same
				// instant and can exhaust every attempt before the winner
				// finishes its commit.
				var backoffMs = Math.Min(
					(UploadAdmissionService._RetryBackoffBaseMs << Math.Min(attempt, UploadAdmissionService._RetryBackoffMaxShift))
						+ Random.Shared.Next(UploadAdmissionService._RetryBackoffJitterMs),
					UploadAdmissionService._RetryBackoffCeilingMs
				);
				await Task.Delay(backoffMs, cancellationToken);
			}
		}
	}

	private static bool _IsRetryableSerializationFailure(Exception exception) {
		var postgres = exception as PostgresException;
		if (postgres is null && exception is DbUpdateException wrapped) {
			postgres = wrapped.InnerException as PostgresException;
		}
		if (postgres is null) {
			return false;
		}
		return postgres.SqlState
			is PostgresErrorCodes.SerializationFailure
				or PostgresErrorCodes.DeadlockDetected;
	}

	private async Task<UploadAdmissionScope> _BeginReservationAttemptAsync(
		Guid staffUserId,
		long bytes,
		string purpose,
		CancellationToken cancellationToken
	) {
		var transaction = await dbContext.Database.BeginTransactionAsync(
			UploadAdmissionService._AdmissionIsolation, cancellationToken
		);

		await this._EnsureBudgetRowsExistAsync(staffUserId, cancellationToken);

		var globalUpdated = await this._TryAddReservedBytesAsync(
			UploadBudgetScope.Global, null, bytes, cancellationToken
		);
		if (globalUpdated == 0) {
			await UploadAdmissionService._TransactionRollbackAsync(transaction);
			return new UploadAdmissionScope(
				this, dbContext, transaction,
				await this._BuildRejectionAsync(
					UploadBudgetScope.Global, null, bytes, cancellationToken
				)
			);
		}

		var creatorUpdated = await this._TryAddReservedBytesAsync(
			UploadBudgetScope.CreatorUser, staffUserId, bytes, cancellationToken
		);
		if (creatorUpdated == 0) {
			// Give the global reservation back before reporting the creator cap.
			await this._SubtractReservedBytesAsync(
				UploadBudgetScope.Global, null, bytes, cancellationToken
			);
			await UploadAdmissionService._TransactionRollbackAsync(transaction);
			return new UploadAdmissionScope(
				this, dbContext, transaction,
				await this._BuildRejectionAsync(
					UploadBudgetScope.CreatorUser, staffUserId, bytes, cancellationToken
				)
			);
		}

		var asset = new UploadAsset {
			RelativePath = string.Empty,
			SizeBytes = bytes,
			ContentType = string.Empty,
			Purpose = purpose,
			State = UploadAssetState.Reserved,
			CreatedByUserId = staffUserId,
		};
		dbContext.UploadAsset.Add(asset);
		await dbContext.SaveChangesAsync(cancellationToken);

		return new UploadAdmissionScope(
			this, dbContext, transaction,
			new UploadAdmissionResult.Accepted(asset)
		);
	}

	// ── helpers ─────────────────────────────────────────────────────────────

	private static async Task _TransactionRollbackAsync(IDbContextTransaction transaction) {
		try {
			await transaction.RollbackAsync();
		} catch {
			// A rollback racing disposal is harmless; the scope re-attempts quietly.
		}
	}

	// Reads the refusing scope's numbers AFTER the rollback so the problem details
	// can name the cause in plain words ("X free, less than this file's Y"). Reads
	// outside the aborted transaction see the last committed accounting.
	private async Task<UploadAdmissionResult.Rejected> _BuildRejectionAsync(
		UploadBudgetScope scope,
		Guid? scopeKeyGuid,
		long requestedBytes,
		CancellationToken cancellationToken
	) {
		var key = scopeKeyGuid?.ToString();
		var hasScopeKey = scopeKeyGuid is not null;
		var budget = await (
			from b in dbContext.UploadBudget.AsNoTracking()
			where b.ScopeKind == scope
				&& (hasScopeKey ? b.ScopeKey == key : b.ScopeKey == null)
			select b
		).FirstOrDefaultAsync(cancellationToken);

		if (budget is null) {
			// Fail closed with honest "nothing known free" accounting.
			return new UploadAdmissionResult.Rejected(scope, long.MaxValue, requestedBytes, long.MaxValue);
		}

		var used = Math.Min(
			budget.ReservedBytes + budget.CommittedBytes,
			budget.MaxBytes
		);
		return new UploadAdmissionResult.Rejected(
			scope, used, requestedBytes, budget.MaxBytes
		);
	}

	private static int _ScopeToInt(UploadBudgetScope scope) {
		return (int)scope;
	}

	private async Task _EnsureBudgetRowsExistAsync(
			Guid staffUserId,
			CancellationToken cancellationToken
		) {
		var env = AppEnvironment.Instance;

		// Idempotent config seeding: ON CONFLICT DO NOTHING means two simultaneous
		// first-admissions cannot double-create rows, and operator-tuned max_bytes
		// survives (only missing rows are inserted). Budgets are config, not data.
		await dbContext.Database.ExecuteSqlAsync(
			$"""
			INSERT INTO upload_budgets (id, scope_kind, scope_key, max_bytes, reserved_bytes, committed_bytes)
			VALUES (uuidv7(), {UploadAdmissionService._ScopeToInt(UploadBudgetScope.Global)}, NULL, {env.UPLOAD_GLOBAL_MAX_BYTES}, 0, 0)
			ON CONFLICT (scope_kind, scope_key) DO NOTHING
			""",
			cancellationToken
		);
		await dbContext.Database.ExecuteSqlAsync(
			$"""
			INSERT INTO upload_budgets (id, scope_kind, scope_key, max_bytes, reserved_bytes, committed_bytes)
			VALUES (uuidv7(), {UploadAdmissionService._ScopeToInt(UploadBudgetScope.CreatorUser)}, {staffUserId.ToString()}, {env.UPLOAD_PER_STAFF_MAX_BYTES}, 0, 0)
			ON CONFLICT (scope_kind, scope_key) DO NOTHING
			""",
			cancellationToken
		);
	}

	private async Task<int> _TryAddReservedBytesAsync(
		UploadBudgetScope scope,
		Guid? scopeKeyGuid,
		long bytes,
		CancellationToken cancellationToken
	) {
		// Two branches instead of a null-typed parameter: Postgres cannot infer the
		// data type of a NULL placeholder inside an OR/IS NULL predicate (42P18),
		// and the branch is known statically here anyway.
		if (scopeKeyGuid is null) {
			return await dbContext.Database.ExecuteSqlAsync(
				$"""
				UPDATE upload_budgets
				SET reserved_bytes = reserved_bytes + {bytes}
				WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
					AND scope_key IS NULL
					AND max_bytes - reserved_bytes - committed_bytes >= {bytes}
				""",
				cancellationToken
			);
		}

		return await dbContext.Database.ExecuteSqlAsync(
			$"""
			UPDATE upload_budgets
			SET reserved_bytes = reserved_bytes + {bytes}
			WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
				AND scope_key = {scopeKeyGuid.ToString()}
				AND max_bytes - reserved_bytes - committed_bytes >= {bytes}
			""",
			cancellationToken
		);
	}

	private async Task _SubtractReservedBytesAsync(
		UploadBudgetScope scope,
		Guid? scopeKeyGuid,
		long bytes,
		CancellationToken cancellationToken
	) {
		if (scopeKeyGuid is null) {
			await dbContext.Database.ExecuteSqlAsync(
				$"""
				UPDATE upload_budgets
				SET reserved_bytes = reserved_bytes - {bytes}
				WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
					AND scope_key IS NULL
				""",
				cancellationToken
			);
			return;
		}

		await dbContext.Database.ExecuteSqlAsync(
			$"""
			UPDATE upload_budgets
			SET reserved_bytes = reserved_bytes - {bytes}
			WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
				AND scope_key = {scopeKeyGuid.ToString()}
			""",
			cancellationToken
		);
	}

	internal async Task MoveReservedToCommittedAsync(
		UploadBudgetScope scope,
		Guid? scopeKeyGuid,
		long bytes,
		CancellationToken cancellationToken
	) {
		if (scopeKeyGuid is null) {
			await dbContext.Database.ExecuteSqlAsync(
				$"""
				UPDATE upload_budgets
				SET reserved_bytes = reserved_bytes - {bytes},
					committed_bytes = committed_bytes + {bytes}
				WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
					AND scope_key IS NULL
				""",
				cancellationToken
			);
			return;
		}

		await dbContext.Database.ExecuteSqlAsync(
			$"""
			UPDATE upload_budgets
			SET reserved_bytes = reserved_bytes - {bytes},
				committed_bytes = committed_bytes + {bytes}
			WHERE scope_kind = {UploadAdmissionService._ScopeToInt(scope)}
				AND scope_key = {scopeKeyGuid.ToString()}
			""",
			cancellationToken
		);
	}
}
