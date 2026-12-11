using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Uploads.Audit;
using PublyApp.Api.Modules.Uploads.Entities;
using PublyApp.Api.Modules.Uploads.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Uploads.Jobs;

// Direct-invocation specs against REAL Postgres (Testcontainers): the guarantees under
// test — the locked final zero-reference recheck and the same-statement budget
// release — only exist inside the database. Isolation follows the retention-sweep
// convention: every asset carries a Guid-unique path owned by the test, assertions
// read only those rows/budget DELTAS (before → after around HandleAsync), and each
// test removes its own rows in finally.
public sealed class UploadOrphanReclaimerHandlerSpec : IClassFixture<ApiFixture> {
	private const string _Purpose = Infrastructure.Storage.UploadAdmissionService.StaffUploadPurpose;

	private readonly ApiFixture _Fixture;

	public UploadOrphanReclaimerHandlerSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldReclaimAnOrphanPastItsGraceWindowAndReleaseBothBudgetScopes() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("reclaim");
		var userId = await this._SeedUserAsync();
		var sizeBytes = 4096L;
		await this._SeedLiveAssetAsync(path, userId, sizeBytes, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(path);
		await this._SeedBlobFileAsync(path);
		var globalBefore = await this._ReadGlobalBudgetAsync();
		var creatorBefore = await this._ReadCreatorBudgetAsync(userId);

		var outcome = await this._RunHandlerAsync();

		outcome.Should().BeOfType<JobOutcome.Success>();
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == path);
		asset.State.Should().Be(UploadAssetState.Deleted,
			"the sweeper performs the documented Orphaned → Deleted transition");
		this._BlobExists(path).Should().BeFalse(
			"the blob must be physically removed before the row is flipped");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore - sizeBytes,
			"committed_bytes must drop by the reclaimed bytes in the same statement");
		(await this._ReadCreatorBudgetAsync(userId)).Should().Be(creatorBefore - sizeBytes,
			"the creator scope must be debited together with the global scope");

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldWriteADurableAuditEntryWithTheCauseOfTheDeletion() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("audit");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(path);

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var audits = await verify.AuditLog.AsNoTracking()
			.Where(a => a.Action == UploadAuditActions.Upload.Asset.Deleted
				&& a.Details != null && a.Details.Contains(path))
			.ToListAsync();
		audits.Should().HaveCount(1,
			"the asset row survives as history but the audit trail records the physical deletion");
		audits[0].UserId.Should().Be(userId);

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldNeverReclaimAnOrphanInsideItsGraceWindow() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("inside-window");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Orphaned);
		await this._SetInsideGraceWindowAsync(path);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == path);
		asset.State.Should().Be(UploadAssetState.Orphaned,
			"delete_not_before has not passed; the sweeper must wait");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore);

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldNeverReclaimAReferencedAssetEvenWhenItsWindowHasPassed() {
		// The final TOCTOU recheck: a row that LOOKS eligible by its timestamps but
		// carries references (or left the Orphaned state) must survive the sweep.
		// Under the row lock the DELETE-side predicate restates state = Orphaned and
		// reference_count = 0, so a late acquire can never lose its blob.
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("referenced-guard");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Referenced);
		await this._ForceStaleTimestampsAsync(path);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == path);
		asset.State.Should().Be(UploadAssetState.Referenced,
			"a referenced asset is never reclaimable, whatever its timestamps say");
		asset.ReferenceCount.Should().BeGreaterThan(0);
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore);

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldDeleteAStaleReservedRowAndReleaseItsReservedBytes() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("stale-reserved");
		var userId = await this._SeedUserAsync();
		var sizeBytes = 2048L;
		await this._SeedLiveAssetAsync(path, userId, sizeBytes, UploadAssetState.Reserved);
		await this._BackdateUpdatedAtAsync(path, minutes: 10_000);
		var globalReservedBefore = await this._ReadGlobalReservedAsync();
		var creatorReservedBefore = await this._ReadCreatorReservedAsync(userId);
		var globalCommittedBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking().AnyAsync(a => a.RelativePath == path))
			.Should().BeFalse(
				"a stale reservation vanishes entirely, exactly like a rolled-back one");
		(await this._ReadGlobalReservedAsync()).Should().Be(globalReservedBefore - sizeBytes,
			"the abandoned hold on the global pool must return");
		(await this._ReadCreatorReservedAsync(userId)).Should().Be(creatorReservedBefore - sizeBytes,
			"the abandoned hold on the creator pool must return");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalCommittedBefore,
			"releasing a reservation never touches committed bytes");

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldReleaseCommittedBytesPerCreatorWhenSeveralCreatorsShareABatch() {
		var paths = new[] {
			UploadOrphanReclaimerHandlerSpec._UniquePath("orphan-multi-a1"),
			UploadOrphanReclaimerHandlerSpec._UniquePath("orphan-multi-a2"),
			UploadOrphanReclaimerHandlerSpec._UniquePath("orphan-multi-b1"),
		};
		var creatorA = await this._SeedUserAsync();
		var creatorB = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(paths[0], creatorA, 2048, UploadAssetState.Orphaned);
		await this._SeedLiveAssetAsync(paths[1], creatorA, 4096, UploadAssetState.Orphaned);
		await this._SeedLiveAssetAsync(paths[2], creatorB, 1024, UploadAssetState.Orphaned);
		foreach (var path in paths) {
			await this._MakeOrphanEligibleAsync(path);
			await this._SeedBlobFileAsync(path);
		}
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore - 7168,
			"the global pool gets back every orphan of the batch, once per row");
		(await this._ReadCreatorBudgetAsync(creatorA)).Should().Be(0,
			"creator A gets back exactly its own 2048 + 4096");
		(await this._ReadCreatorBudgetAsync(creatorB)).Should().Be(0,
			"creator B gets back exactly its own 1024, not the batch total");

		foreach (var path in paths) {
			await this._CleanupAsync(path);
		}
	}

	// #2731, deterministic. The admission order is: global row, then creator row.
	// The old release locked in heap order, so with the global tuple physically
	// AFTER the creator tuple it took the creator row first and deadlocked against
	// an admission (holder = admission step 1 on the global row, then step 2 on
	// the creator row). CLUSTER on a temporary index forces that physical order,
	// the ctid check proves the precondition, and lock_timeout turns the deadlock
	// into a failure instead of a hang.
	[Fact]
	public async Task ItShouldNeverHoldACreatorBudgetRowWhileQueuedBehindTheGlobalRow() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("orphan-lock-order");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 2048, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(path);
		await this._SeedBlobFileAsync(path);

		await using (var layout = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await layout.Database.ExecuteSqlRawAsync(
				"CREATE INDEX tmp_budget_global_last ON upload_budgets (scope_kind DESC, scope_key)");
			await layout.Database.ExecuteSqlRawAsync(
				"CLUSTER upload_budgets USING tmp_budget_global_last");
			await layout.Database.ExecuteSqlRawAsync("DROP INDEX tmp_budget_global_last");
			await layout.Database.ExecuteSqlRawAsync("ANALYZE upload_budgets");
			var globalIsPhysicallyLast = await layout.Database.SqlQuery<bool>($"""
				SELECT (SELECT ctid FROM upload_budgets
						WHERE scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL)
					> (SELECT ctid FROM upload_budgets
						WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
							AND scope_key = {userId.ToString()}) AS "Value"
				""").SingleAsync();
			globalIsPhysicallyLast.Should().BeTrue(
				"precondition: the global tuple must sit after the creator tuple");
		}

		await using var holder = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await using var holderTransaction = await holder.Database.BeginTransactionAsync();
		var holderPid = await holder.Database.SqlQuery<int>(
			$"""SELECT pg_backend_pid() AS "Value" """).SingleAsync();
		await holder.Database.ExecuteSqlAsync($"""
			SELECT 1 FROM upload_budgets
			WHERE scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL
			FOR UPDATE
			""");

		var handlerRun = Task.Run(() => this._RunHandlerAsync());
		Exception? admissionFailure = null;
		try {
			await using var probe = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
			var queued = 0;
			for (var attempt = 0; attempt < 100 && queued == 0; attempt++) {
				await Task.Delay(100);
				queued = await probe.Database.SqlQuery<int>($"""
					SELECT count(*)::int AS "Value" FROM pg_stat_activity
					WHERE {holderPid} = ANY(pg_blocking_pids(pid))
					""").SingleAsync();
			}
			queued.Should().BeGreaterThan(0,
				"the reclaimer must be queued behind the held global row");

			try {
				await holder.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '2s'");
				await holder.Database.ExecuteSqlAsync($"""
					SELECT 1 FROM upload_budgets
					WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
						AND scope_key = {userId.ToString()}
					FOR UPDATE
					""");
			} catch (Exception exception) {
				admissionFailure = exception;
			}
		} finally {
			if (admissionFailure is null) {
				await holderTransaction.CommitAsync();
			} else {
				await holderTransaction.RollbackAsync();
			}
		}

		admissionFailure.Should().BeNull(
			"the admission's second step (creator row) must not wait on a reclaimer that "
			+ "already holds it while queued behind the global row");
		var act = async () => await handlerRun;
		await act.Should().NotThrowAsync(
			"the reclaimer must not be chosen as a deadlock victim either");
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking().SingleAsync(a => a.RelativePath == path))
			.State.Should().Be(UploadAssetState.Deleted);

		await this._CleanupAsync(path);
	}

	// #2762 review M1: a Stored candidate is CLAIMED (Orphaned) before any blob is
	// deleted, so an acquire landing while the batch is still deleting blobs fails
	// instead of reviving a row whose blob is gone.
	[Fact]
	public async Task ItShouldRefuseALateAcquireOnAStoredCandidateWhoseBlobIsBeingDeleted() {
		var firstPath = UploadOrphanReclaimerHandlerSpec._UniquePath("claim-first");
		var secondPath = UploadOrphanReclaimerHandlerSpec._UniquePath("claim-second");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(firstPath, userId, 2048, UploadAssetState.Stored);
		await Task.Delay(20);
		await this._SeedLiveAssetAsync(secondPath, userId, 1024, UploadAssetState.Stored);
		await this._BackdateUpdatedAtAsync(firstPath, minutes: 10_000);
		await this._BackdateUpdatedAtAsync(secondPath, minutes: 10_000);

		var lateAcquire = false;
		var storage = new RecordingFileStorage(async deletedPath => {
			if (deletedPath != secondPath) {
				return;
			}
			using var scope = this._Fixture.Factory.Services.CreateScope();
			lateAcquire = await scope.ServiceProvider
				.GetRequiredService<IUploadAssetReferenceService>()
				.TryAddReferenceAsync(firstPath);
		});

		await this._RunHandlerAsync(storage);

		storage.Deleted.Should().Contain(firstPath, "precondition: the first blob is deleted before the second");
		lateAcquire.Should().BeFalse(
			"the first row is already claimed (Orphaned): a late acquire must be refused");
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking().SingleAsync(a => a.RelativePath == firstPath))
			.State.Should().Be(UploadAssetState.Deleted,
				"no live Referenced row may be left without its blob");

		await this._CleanupAsync(firstPath);
		await this._CleanupAsync(secondPath);
	}

	// #2762 review m5: one drifted creator budget must not block the healthy rows
	// of the batch; the drifted row stays accounted (Orphaned) and is retried.
	[Fact]
	public async Task ItShouldStillReleaseHealthyRowsWhenOneCreatorBudgetHasDrifted() {
		var driftedPath = UploadOrphanReclaimerHandlerSpec._UniquePath("drifted");
		var healthyPath = UploadOrphanReclaimerHandlerSpec._UniquePath("healthy");
		var driftedCreator = await this._SeedUserAsync();
		var healthyCreator = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(driftedPath, driftedCreator, 2048, UploadAssetState.Orphaned);
		await this._SeedLiveAssetAsync(healthyPath, healthyCreator, 1024, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(driftedPath);
		await this._MakeOrphanEligibleAsync(healthyPath);
		await this._SeedBlobFileAsync(driftedPath);
		await this._SeedBlobFileAsync(healthyPath);
		await using (var drift = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await drift.Database.ExecuteSqlAsync($"""
				UPDATE upload_budgets SET committed_bytes = 0
				WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {driftedCreator.ToString()}
				""");
		}
		var globalBefore = await this._ReadGlobalBudgetAsync();

		var outcome = await this._RunHandlerAsync();

		outcome.Should().BeOfType<JobOutcome.Success>();
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking().SingleAsync(a => a.RelativePath == healthyPath))
			.State.Should().Be(UploadAssetState.Deleted, "the healthy row still progresses");
		(await verify.UploadAsset.AsNoTracking().SingleAsync(a => a.RelativePath == driftedPath))
			.State.Should().Be(UploadAssetState.Orphaned,
				"the drifted row stays accounted instead of corrupting the numbers");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore - 1024,
			"only the healthy row's bytes left the global pool");
		(await this._ReadCreatorBudgetAsync(healthyCreator)).Should().Be(0);

		await this._CleanupAsync(driftedPath);
		await this._CleanupAsync(healthyPath);
	}

	// #2762 round 2: a drifted row refused with 23514 must leave the scan window
	// (backoff), otherwise more than one batch of them sits at the head of the
	// scan forever and the healthy orphans behind them are never reclaimed.
	[Fact]
	public async Task ItShouldReclaimAHealthyOrphanBehindMoreDriftedRowsThanOneBatch() {
		var prefix = $"uploads/spec-reclaimer/drift-queue-{Guid.NewGuid():N}";
		var healthyPath = $"{prefix}/healthy.png";
		var driftedCreator = await this._SeedUserAsync();
		var healthyCreator = await this._SeedUserAsync();
		const int driftedCount = 205;
		for (var index = 0; index < driftedCount; index++) {
			await this._SeedLiveAssetAsync(
				$"{prefix}/drifted-{index}.png", driftedCreator, 1024, UploadAssetState.Orphaned
			);
		}
		await this._SeedLiveAssetAsync(healthyPath, healthyCreator, 1024, UploadAssetState.Orphaned);
		await using (var setup = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			// Every drifted row sorts before the healthy one (older horizon) and its
			// creator's committed bytes are gone: each release is refused with 23514.
			await setup.Database.ExecuteSqlAsync($"""
				UPDATE upload_assets
				SET updated_at = NOW() - interval '8 days',
					delete_not_before = NOW() - interval '2 days'
				WHERE relative_path LIKE {prefix + "/drifted-%"}
				""");
			await setup.Database.ExecuteSqlAsync($"""
				UPDATE upload_assets
				SET updated_at = NOW() - interval '8 days',
					delete_not_before = NOW() - interval '1 day'
				WHERE relative_path = {healthyPath}
				""");
			await setup.Database.ExecuteSqlAsync($"""
				UPDATE upload_budgets SET committed_bytes = 0
				WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {driftedCreator.ToString()}
				""");
		}

		var logger = new WarningCountingLogger();
		for (var pass = 0; pass < 3; pass++) {
			await this._RunHandlerAsync(logger: logger);
		}

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking().SingleAsync(a => a.RelativePath == healthyPath))
			.State.Should().Be(UploadAssetState.Deleted,
				"drifted rows must not starve the healthy orphan queued behind them");
		(await verify.UploadAsset.AsNoTracking()
			.CountAsync(a => a.RelativePath.StartsWith(prefix + "/drifted-")
				&& a.State == UploadAssetState.Orphaned))
			.Should().Be(driftedCount, "drifted rows stay Orphaned and fully accounted");
		logger.Warnings.Should().BeLessThan(10,
			"warnings are aggregated per batch, not one per drifted row");

		await using var cleanup = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await cleanup.Database.ExecuteSqlAsync($"""
			DELETE FROM upload_assets WHERE relative_path LIKE {prefix + "/%"}
			""");
	}

	// #2762 review M3: the budget half of both release statements is the ONE
	// shared builder, so the lock order cannot drift in one copy.
	[Fact]
	public void ItShouldBuildBothReleaseStatementsFromTheSharedBudgetReleaseBuilder() {
		var committed = UploadOrphanReclaimerHandler.BudgetReleaseCtes(
			UploadOrphanReclaimerHandler.ReleaseSource.Target,
			UploadOrphanReclaimerHandler.BudgetColumn.CommittedBytes
		);
		var reserved = UploadOrphanReclaimerHandler.BudgetReleaseCtes(
			UploadOrphanReclaimerHandler.ReleaseSource.Stale,
			UploadOrphanReclaimerHandler.BudgetColumn.ReservedBytes
		);

		UploadOrphanReclaimerHandler.OrphanReleaseSql().Should().Contain(committed);
		UploadOrphanReclaimerHandler.StaleReleaseSql().Should().Contain(reserved);
		committed.Should().Contain("ORDER BY (b.scope_kind = 10) DESC, b.scope_key");
		committed.Replace("target", "stale").Replace("committed_bytes", "reserved_bytes")
			.Should().Be(reserved, "the two statements differ only by source CTE and column");
	}

	[Fact]
	public async Task ItShouldReleaseEveryStaleReservationOfOneCreatorInTheSameBatch() {
		var firstPath = UploadOrphanReclaimerHandlerSpec._UniquePath("stale-reserved-a");
		var secondPath = UploadOrphanReclaimerHandlerSpec._UniquePath("stale-reserved-b");
		var userId = await this._SeedUserAsync();
		var globalReservedBefore = await this._ReadGlobalReservedAsync();
		await this._SeedLiveAssetAsync(firstPath, userId, 2048, UploadAssetState.Reserved);
		await this._SeedLiveAssetAsync(secondPath, userId, 4096, UploadAssetState.Reserved);
		await this._BackdateUpdatedAtAsync(firstPath, minutes: 10_000);
		await this._BackdateUpdatedAtAsync(secondPath, minutes: 10_000);

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.UploadAsset.AsNoTracking()
			.AnyAsync(a => a.RelativePath == firstPath || a.RelativePath == secondPath))
			.Should().BeFalse("both stale reservations are deleted");
		(await this._ReadGlobalReservedAsync()).Should().Be(globalReservedBefore,
			"both holds on the global pool must return, not just one");
		(await this._ReadCreatorReservedAsync(userId)).Should().Be(0,
			"both holds on the creator pool must return, not just one");

		await this._CleanupAsync(firstPath);
		await this._CleanupAsync(secondPath);
	}

	[Fact]
	public async Task ItShouldReleaseStaleReservationsPerCreatorWhenSeveralCreatorsShareABatch() {
		var paths = new[] {
			UploadOrphanReclaimerHandlerSpec._UniquePath("stale-multi-a1"),
			UploadOrphanReclaimerHandlerSpec._UniquePath("stale-multi-a2"),
			UploadOrphanReclaimerHandlerSpec._UniquePath("stale-multi-b1"),
		};
		var creatorA = await this._SeedUserAsync();
		var creatorB = await this._SeedUserAsync();
		var globalReservedBefore = await this._ReadGlobalReservedAsync();
		await this._SeedLiveAssetAsync(paths[0], creatorA, 2048, UploadAssetState.Reserved);
		await this._SeedLiveAssetAsync(paths[1], creatorA, 4096, UploadAssetState.Reserved);
		await this._SeedLiveAssetAsync(paths[2], creatorB, 1024, UploadAssetState.Reserved);
		foreach (var path in paths) {
			await this._BackdateUpdatedAtAsync(path, minutes: 10_000);
		}

		await this._RunHandlerAsync();

		(await this._ReadGlobalReservedAsync()).Should().Be(globalReservedBefore,
			"every hold on the global pool returns, once per stale row");
		(await this._ReadCreatorReservedAsync(creatorA)).Should().Be(0,
			"creator A gets back exactly its own 2048 + 4096");
		(await this._ReadCreatorReservedAsync(creatorB)).Should().Be(0,
			"creator B gets back exactly its own 1024, not the batch total");

		foreach (var path in paths) {
			await this._CleanupAsync(path);
		}
	}

	[Fact]
	public async Task ItShouldNotTouchAFreshReservedRow() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("fresh-reserved");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Reserved);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == path);
		asset.State.Should().Be(UploadAssetState.Reserved,
			"an in-flight upload attempt is nobody's garbage");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore);

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldBeIdempotentWhenRunTwice() {
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("idempotent");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(path);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();
		await this._RunHandlerAsync();

		var globalAfterSecondRun = await this._ReadGlobalBudgetAsync();
		globalAfterSecondRun.Should().Be(globalBefore - 1024,
			"the second pass must find nothing eligible and debit nothing further");
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await verify.AuditLog.AsNoTracking().CountAsync(a =>
				a.Action == UploadAuditActions.Upload.Asset.Deleted && a.Details != null
				&& a.Details.Contains(path)))
			.Should().Be(1, "one physical deletion, one audit entry");

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldKeepARowAccountedWhenItsBlobCannotBeRemoved() {
		// A storage layer that cannot delete must never cause unaccounted bytes: the
		// handler skips the row (leaving it Orphaned and fully budgeted) and bumps
		// updated_at so the retry spaces out instead of starving later candidates.
		var path = UploadOrphanReclaimerHandlerSpec._UniquePath("blob-failure");
		var userId = await this._SeedUserAsync();
		await this._SeedLiveAssetAsync(path, userId, 1024, UploadAssetState.Orphaned);
		await this._MakeOrphanEligibleAsync(path);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		var outcome = await this._RunHandlerAsync(storage: new BlobSurvivesFileStorage());

		outcome.Should().BeOfType<JobOutcome.Success>(
			"one stuck blob is a postponed row, not a failed sweep");
		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == path);
		asset.State.Should().Be(UploadAssetState.Orphaned,
			"the row must stay in its eligible state for a later pass");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore,
			"bytes still on disk stay fully accounted for");
		asset.UpdatedAt.Should().BeAfter(DateTime.UtcNow.AddMinutes(-1),
			"the failed candidate's updated_at is bumped as a retry backoff");

		await this._CleanupAsync(path);
	}

	[Fact]
	public async Task ItShouldReclaimAStoredOrphanPastItsRetentionTtl() {
		// The fail-soft path keeps bytes accounted as a Stored row nobody
		// references (a blob MAY exist). Past UPLOAD_STORED_ORPHAN_TTL_MINUTES the
		// sweeper closes that last unbounded-growth path.
		var userId = await this._SeedUserAsync();
		var relativePath = await this._WriteCommittedUploadAsync(userId, 1500);
		this._BlobExists(relativePath).Should().BeTrue(
			"precondition: this flow wrote a REAL blob that the sweep must remove"
		);
		await this._BackdateUpdatedAtAsync(relativePath, minutes: 10_000);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == relativePath);
		asset.State.Should().Be(UploadAssetState.Deleted,
			"a Stored orphan past its retention TTL is reclaimable");
		this._BlobExists(relativePath).Should().BeFalse(
			"the physical blob must be removed with the row transition"
		);
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore - 1500,
			"its bytes must leave committed_bytes when the row flips to Deleted");

		await this._CleanupAsync(relativePath);
	}

	[Fact]
	public async Task ItShouldReclaimAStoredOrphanOnlyAfterItsRetentionTtl() {
		var userId = await this._SeedUserAsync();
		var relativePath = await this._WriteCommittedUploadAsync(userId, 1200);
		var globalBefore = await this._ReadGlobalBudgetAsync();

		await this._RunHandlerAsync();

		await using var verify = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var asset = await verify.UploadAsset.AsNoTracking()
			.SingleAsync(a => a.RelativePath == relativePath);
		asset.State.Should().Be(UploadAssetState.Stored,
			"a fresh Stored orphan is inside its retention window");
		(await this._ReadGlobalBudgetAsync()).Should().Be(globalBefore,
			"its bytes stay fully accounted while the window runs");

		await this._CleanupAsync(relativePath);
	}

	[Fact]
	public async Task ItShouldMakeALoweredCeilingAdmissibleAgainAfterReclaiming() {
		// The round-1 review scenario: an operator lowers a budget ceiling below
		// current committed bytes. Admission must fail closed NOW and recover
		// AFTER the sweeper releases the orphan's bytes — no permanent stall.
		var userId = await this._SeedUserAsync();
		var claimedBytes = 3000L;
		var probeBytes = 1000L;
		var relativePath = await this._WriteCommittedUploadAsync(userId, claimedBytes);

		// Drop THIS creator's ceiling below its (solely-owned) committed bytes.
		await using (var lower = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await lower.Database.ExecuteSqlAsync($"""
				UPDATE upload_budgets
				SET max_bytes = {claimedBytes - 100}
				WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {userId.ToString()}
				""");
		}

		using (var refusedScope = this._Fixture.Factory.Services.CreateScope()) {
			var admission = refusedScope.ServiceProvider
				.GetRequiredService<IUploadAdmissionService>();
			var refused = await admission.BeginReservationAsync(
				userId, probeBytes, UploadOrphanReclaimerHandlerSpec._Purpose
			);
			refused.Admission.Should().BeOfType<UploadAdmissionResult.Rejected>()
				.Which.ExhaustedScope.Should().Be(UploadBudgetScope.CreatorUser,
					"the lowered ceiling must refuse new admissions fail-closed");
			await refused.DisposeAsync();
		}

		// A Stored orphan past its retention TTL holds exactly those bytes; the
		// sweep must give them back.
		await this._BackdateUpdatedAtAsync(relativePath, minutes: 10_000);
		await this._RunHandlerAsync();

		using (var admitScope = this._Fixture.Factory.Services.CreateScope()) {
			var admission = admitScope.ServiceProvider
				.GetRequiredService<IUploadAdmissionService>();
			var admitted = await admission.BeginReservationAsync(
				userId, probeBytes, UploadOrphanReclaimerHandlerSpec._Purpose
			);
			admitted.Admission.Should().BeOfType<UploadAdmissionResult.Accepted>(
				"reclaimed bytes must make the lowered ceiling admissible again"
			);
			await admitted.DisposeAsync();
		}

		await this._CleanupAsync(relativePath);
	}

	// ── helpers ─────────────────────────────────────────────────────────────

	// Drives the REAL admission flow end-to-end: reserve against the durable
	// budgets, save a real blob through IFileStorage, mark commit pending, commit.
	// The result is a Stored row nobody references — exactly the shape the
	// fail-soft "blob MAY exist" path leaves behind — with honest accounting.
	private async Task<string> _WriteCommittedUploadAsync(Guid staffUserId, long sizeBytes) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var admission = scope.ServiceProvider.GetRequiredService<IUploadAdmissionService>();
		await using var admissionScope = await admission.BeginReservationAsync(
			staffUserId, sizeBytes, UploadOrphanReclaimerHandlerSpec._Purpose
		);
		var asset = ((UploadAdmissionResult.Accepted)admissionScope.Admission).Asset;
		var storage = scope.ServiceProvider.GetRequiredService<IFileStorage>();
		var relativePath = await storage.SaveAsync(
			new MemoryStream(new byte[sizeBytes]), ".png"
		);
		asset.RelativePath = relativePath;
		asset.ContentType = "image/png";
		admissionScope.MarkCommitPending();
		await admissionScope.CommitAsync();
		return relativePath;
	}

	private static string _UniquePath(string label) {
		return $"uploads/spec-reclaimer/{label}/{Guid.NewGuid():N}.png";
	}

	// Fresh context per assertion batch: raw SQL reads/writes must never ride a
	// shared change tracker, and hard DELETEs bypass the soft-delete interceptor.

	private async Task<JobOutcome> _RunHandlerAsync(
		IFileStorage? storage = null,
		ILogger<UploadOrphanReclaimerHandler>? logger = null
	) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var handler = new UploadOrphanReclaimerHandler(
			dbContext,
			storage ?? scope.ServiceProvider.GetRequiredService<IFileStorage>(),
			scope.ServiceProvider.GetRequiredService<IAuditLogService>(),
			logger ?? NullLogger<UploadOrphanReclaimerHandler>.Instance
		);
		return await handler.HandleAsync(UploadOrphanReclaimerHandlerSpec._FakeContext(handler.JobType), CancellationToken.None);
	}

	private static JobContext _FakeContext(string jobType) {
		return new JobContext {
			JobId = Guid.NewGuid(),
			JobType = jobType,
			Payload = "{}",
			Attempts = 0,
			MaxAttempts = 10,
		};
	}

	private async Task<Guid> _SeedUserAsync() {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var user = new User {
			Email = $"upload-reclaimer-spec-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private async Task _SeedLiveAssetAsync(
		string path,
		Guid userId,
		long sizeBytes,
		UploadAssetState state
	) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.UploadAsset.Add(new UploadAsset {
			RelativePath = path,
			SizeBytes = sizeBytes,
			ContentType = "image/png",
			Purpose = UploadOrphanReclaimerHandlerSpec._Purpose,
			State = state,
			ReferenceCount = state == UploadAssetState.Referenced ? 1 : 0,
			DeleteNotBefore = state == UploadAssetState.Orphaned
				? DateTime.UtcNow.AddDays(-7)
				: null,
			CreatedByUserId = userId,
		});
		await db.SaveChangesAsync();

		// Budget rows are config, not data: they exist only after the first
		// admission seeded them. Mirror that idempotent seeding, then account the
		// seeded bytes like the real flows would have: Stored+ rows live in
		// committed_bytes, Reserved rows in reserved_bytes.
		var env = Lib.AppEnvironment.Instance;
		await db.Database.ExecuteSqlAsync($"""
			INSERT INTO upload_budgets (id, scope_kind, scope_key, max_bytes, reserved_bytes, committed_bytes)
			VALUES (uuidv7(), {(int)UploadBudgetScope.Global}, NULL, {env.UPLOAD_GLOBAL_MAX_BYTES}, 0, 0)
			ON CONFLICT (scope_kind, scope_key) DO NOTHING
			""");
		await db.Database.ExecuteSqlAsync($"""
			INSERT INTO upload_budgets (id, scope_kind, scope_key, max_bytes, reserved_bytes, committed_bytes)
			VALUES (uuidv7(), {(int)UploadBudgetScope.CreatorUser}, {userId.ToString()}, {env.UPLOAD_PER_STAFF_MAX_BYTES}, 0, 0)
			ON CONFLICT (scope_kind, scope_key) DO NOTHING
			""");
		await db.Database.ExecuteSqlAsync($"""
			UPDATE upload_budgets
			SET committed_bytes = committed_bytes + {sizeBytes}
			WHERE (scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL)
				OR (scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {userId.ToString()})
			""");
		if (state == UploadAssetState.Reserved) {
			await db.Database.ExecuteSqlAsync($"""
				UPDATE upload_budgets
				SET committed_bytes = committed_bytes - {sizeBytes},
					reserved_bytes = reserved_bytes + {sizeBytes}
				WHERE (scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL)
					OR (scope_kind = {(int)UploadBudgetScope.CreatorUser}
						AND scope_key = {userId.ToString()})
				""");
		}
	}

	// Makes an Orphaned row look naturally aged: its timestamps predate its
	// delete_not_before (the release stamped them together, days ago), so the
	// candidate scan accepts it the way production rows arrive.
	private async Task _MakeOrphanEligibleAsync(string path) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await dbContext.Database.ExecuteSqlAsync($"""
			UPDATE upload_assets
			SET updated_at = NOW() - interval '8 days',
				delete_not_before = NOW() - interval '1 day'
			WHERE relative_path = {path}
			""");
	}

	// An Orphaned row whose grace window has NOT passed yet: delete_not_before sits
	// in the future while updated_at is old enough to pass the scan's age filter.
	private async Task _SetInsideGraceWindowAsync(string path) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await dbContext.Database.ExecuteSqlAsync($"""
			UPDATE upload_assets
			SET delete_not_before = NOW() + interval '1 hour',
				updated_at = NOW() - interval '8 days'
			WHERE relative_path = {path}
			""");
	}

	// Timestamps alone must never make a row eligible: this ages an asset that is
	// NOT Orphaned-with-zero-references so the state/recount predicates (not the
	// clock) are what protect it.
	private async Task _ForceStaleTimestampsAsync(string path) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await dbContext.Database.ExecuteSqlAsync($"""
			UPDATE upload_assets
			SET updated_at = NOW() - interval '8 days',
				delete_not_before = NOW() - interval '1 day'
			WHERE relative_path = {path}
			""");
	}

	private async Task _BackdateUpdatedAtAsync(string path, int minutes) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await dbContext.Database.ExecuteSqlAsync($"""
			UPDATE upload_assets
			SET updated_at = NOW() - make_interval(mins => {minutes})
			WHERE relative_path = {path}
			""");
	}

	// Writes a real blob through the app's own storage so the happy-path spec proves
	// the physical removal end-to-end.
	private async Task _SeedBlobFileAsync(string path) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var storage = scope.ServiceProvider.GetRequiredService<IFileStorage>();
		var fullPath = Path.Combine(storage.RootPath, path.Replace('/', Path.DirectorySeparatorChar));
		Directory.CreateDirectory(Path.GetDirectoryName(fullPath).Required());
		await File.WriteAllBytesAsync(fullPath, [1, 2, 3, 4]);
	}

	private bool _BlobExists(string path) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var storage = scope.ServiceProvider.GetRequiredService<IFileStorage>();
		var fullPath = Path.Combine(storage.RootPath, path.Replace('/', Path.DirectorySeparatorChar));
		return File.Exists(fullPath);
	}

	// Budget numbers move with every concurrent test-host activity, so assertions
	// consume DELTAS around HandleAsync rather than absolute values.
	private async Task<long> _ReadGlobalBudgetAsync() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var value = await dbContext.Database
			.SqlQuery<long?>($"""
				SELECT committed_bytes AS "Value"
				FROM upload_budgets
				WHERE scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL
				LIMIT 1
				""")
			.FirstOrDefaultAsync();
		return value ?? 0;
	}

	private async Task<long> _ReadCreatorBudgetAsync(Guid userId) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var value = await dbContext.Database
			.SqlQuery<long?>($"""
				SELECT committed_bytes AS "Value"
				FROM upload_budgets
				WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {userId.ToString()}
				LIMIT 1
				""")
			.FirstOrDefaultAsync();
		return value ?? 0;
	}

	// Reserved rows hold their bytes in reserved_bytes, not committed_bytes.
	private async Task<long> _ReadGlobalReservedAsync() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var value = await dbContext.Database
			.SqlQuery<long?>($"""
				SELECT reserved_bytes AS "Value"
				FROM upload_budgets
				WHERE scope_kind = {(int)UploadBudgetScope.Global} AND scope_key IS NULL
				LIMIT 1
				""")
			.FirstOrDefaultAsync();
		return value ?? 0;
	}

	private async Task<long> _ReadCreatorReservedAsync(Guid userId) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var value = await dbContext.Database
			.SqlQuery<long?>($"""
				SELECT reserved_bytes AS "Value"
				FROM upload_budgets
				WHERE scope_kind = {(int)UploadBudgetScope.CreatorUser}
					AND scope_key = {userId.ToString()}
				LIMIT 1
				""")
			.FirstOrDefaultAsync();
		return value ?? 0;
	}

	// Removes exactly the rows this test created: the asset row(s) by unique path,
	// plus the audit entries the reclaimer wrote about them. Raw SQL because a
	// Deleted asset row must leave without tripping the soft-delete interceptor.
	private async Task _CleanupAsync(string path) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var auditAction = UploadAuditActions.Upload.Asset.Deleted;
		var auditPattern = $"%{path}%";
		await dbContext.Database.ExecuteSqlAsync($"""
			DELETE FROM audit_logs
			WHERE action = {auditAction} AND details LIKE {auditPattern}
			""");
		await dbContext.Database.ExecuteSqlAsync($"""
			DELETE FROM upload_assets WHERE relative_path = {path}
			""");
	}

	/// <summary>
	/// Storage double whose DeleteAsync reports the blob SURVIVING — the shape the
	/// handler must treat as "bytes may still exist".
	/// </summary>
	private sealed class BlobSurvivesFileStorage : IFileStorage {
		public string RootPath {
			get { return Path.Combine(Path.GetTempPath(), "upload-reclaimer-spec-unused"); }
		}

		public Task<string> SaveAsync(
			Stream content,
			string extension,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException("This spec double never saves.");
		}

		public Task<byte[]?> ReadAsync(
			string relativePath,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException("This spec double never reads.");
		}

		public Task<bool> DeleteAsync(
			string relativePath,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(false);
		}
	}

	/// <summary>
	/// Storage double that reports every blob removed, records the paths, and
	/// runs a hook after each delete (to simulate a concurrent writer).
	/// </summary>
	private sealed class RecordingFileStorage(Func<string, Task> afterDelete) : IFileStorage {
		public List<string> Deleted { get; } = [];

		public string RootPath {
			get { return Path.Combine(Path.GetTempPath(), "upload-reclaimer-spec-unused"); }
		}

		public Task<string> SaveAsync(
			Stream content,
			string extension,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException("This spec double never saves.");
		}

		public Task<byte[]?> ReadAsync(
			string relativePath,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException("This spec double never reads.");
		}

		public async Task<bool> DeleteAsync(
			string relativePath,
			CancellationToken cancellationToken = default
		) {
			this.Deleted.Add(relativePath);
			await afterDelete(relativePath);
			return true;
		}
	}

	private sealed class WarningCountingLogger : ILogger<UploadOrphanReclaimerHandler> {
		public int Warnings { get; private set; }

		public IDisposable? BeginScope<TState>(TState state) where TState : notnull {
			return null;
		}

		public bool IsEnabled(LogLevel logLevel) {
			return true;
		}

		public void Log<TState>(
			LogLevel logLevel,
			EventId eventId,
			TState state,
			Exception? exception,
			Func<TState, Exception?, string> formatter
		) {
			if (logLevel == LogLevel.Warning) {
				this.Warnings += 1;
			}
		}
	}
}
