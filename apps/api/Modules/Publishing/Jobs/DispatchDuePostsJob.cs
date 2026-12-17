using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Publishing.Jobs;

/// <summary>
/// The every-minute due scan for scheduled publications (Epic D3): claims every
/// due Scheduled publication and enqueues exactly one keyed
/// publishing.publish-publication.v1 job per claimed row. Claiming uses raw SQL
/// <c>FOR UPDATE SKIP LOCKED</c> so two concurrent scans never claim the same
/// row; the enqueue carries <see cref="PublicationIdempotencyKey.For"/> so the
/// partial unique index on job_queue makes in-flight duplicates impossible even
/// if two workers interleave between the claim and the insert.
/// </summary>
public sealed class DispatchDuePostsJob : IJobHandler {
	public const string JobKey = "publishing.dispatch-due-posts.v1";

	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;
	private readonly IPublicationStatusTransitionService _Transitions;

	public DispatchDuePostsJob(
		AppDbContext dbContext,
		IJobEnqueuer jobEnqueuer,
		IPublicationStatusTransitionService transitions
	) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
		this._Transitions = transitions;
	}

	public string JobType {
		get { return DispatchDuePostsJob.JobKey; }
	}

	public async Task<JobOutcome> HandleAsync(
		JobContext context,
		CancellationToken cancellationToken
	) {
		var scheduledStatus = (int)PublicationStatus.Scheduled;

		// JUSTIFIED cross-tenant: a platform job. This context carries no tenant, so the scan
		// below sees every tenant's due publications on purpose.

		// One transaction spans the whole claim -> keyed-enqueue -> InProgress
		// sequence: the FOR UPDATE row locks live exactly as long as the dedup
		// inserts, so a competing scan either SKIPS the still-locked row or
		// finds it already InProgress — never both enqueued.
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		var claimedIds = await this._DbContext.Database
			.SqlQuery<Guid>($"""
				SELECT id AS "Value" FROM publications
				WHERE status = {scheduledStatus} AND is_deleted = false
					AND scheduled_at_utc <= now()
				ORDER BY scheduled_at_utc, id
				LIMIT {DispatchDuePostsJob._DueScanBatchSize}
				FOR UPDATE SKIP LOCKED
				""")
			.ToListAsync(cancellationToken);

		var tenants = await this._TenantsOfAsync(claimedIds, cancellationToken);
		foreach (var publicationId in claimedIds) {
			cancellationToken.ThrowIfCancellationRequested();

			var (tenantId, isUsable) = tenants[publicationId];
			if (!isUsable) {
				// #1488: nothing goes out for a suspended or deleted organisation. Paused, not
				// left Scheduled: reactivation would otherwise send every late post at once.
				_ = await this._Transitions.MarkPausedAsync(
					new MarkPublicationPausedArgs(
						publicationId,
						tenantId,
						null,
						PublicationFailureCategory.RetryLater,
						PublicationFailureReason.OrganisationUnusable
					),
					cancellationToken
				);
				continue;
			}

			var key = PublicationIdempotencyKey.For(publicationId);
			_ = await this._JobEnqueuer.EnqueueAsync(
				PublishingJobs.PublishPublicationV1,
				new PublishPublicationPayload {
					PublicationId = publicationId,
					IdempotencyKey = key,
				},
				// The publish job works on this one tenant's data: its worker context is scoped to it.
				new EnqueueOptions { IdempotencyKey = key, TenantId = tenantId },
				cancellationToken
			);

			_ = await this._Transitions.MarkInProgressAsync(
				new MarkPublicationInProgressArgs(publicationId, tenantId),
				cancellationToken
			);
		}

		await transaction.CommitAsync(cancellationToken);
		return JobOutcome.Succeeded;
	}

	private const int _DueScanBatchSize = 200;

	// One left join for the whole batch: each claimed publication's tenant and whether that
	// tenant is usable (Tenant.IsUsable, the one rule). A publication that vanished after the
	// claim is absent from the result, so the transaction rolls back.
	private async Task<Dictionary<Guid, (Guid TenantId, bool IsUsable)>> _TenantsOfAsync(
		List<Guid> publicationIds,
		CancellationToken cancellationToken
	) {
		var nullableIds = publicationIds.Select(id => (Guid?)id).ToList();
		var rows = await (
			from p in this._DbContext.Publication.AsNoTracking()
			where nullableIds.Contains(p.Id)
			join t in this._DbContext.Tenant.AsNoTracking().Where(Tenant.IsUsable)
				on p.TenantId equals t.Id into usable
			select new { PublicationId = p.Id ?? Guid.Empty, p.TenantId, IsUsable = usable.Any() }
		).ToListAsync(cancellationToken);
		var missing = publicationIds.Except(rows.Select(row => row.PublicationId)).FirstOrDefault();
		if (missing != Guid.Empty) {
			throw new InvalidOperationException(
				$"Claimed publication '{missing}' vanished before "
					+ "MarkInProgress — the transaction must roll back."
			);
		}

		return rows.ToDictionary(row => row.PublicationId, row => (row.TenantId, row.IsUsable));
	}
}
