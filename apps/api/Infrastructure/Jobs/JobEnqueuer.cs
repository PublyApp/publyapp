using System.Diagnostics;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Jobs.Entities;

namespace PublyApp.Api.Infrastructure.Jobs;

/// <inheritdoc cref="IJobEnqueuer"/>
public sealed class JobEnqueuer : IJobEnqueuer {
	private readonly AppDbContext _DbContext;
	private readonly IRequestAuthContext _AuthContext;

	public JobEnqueuer(AppDbContext dbContext, IRequestAuthContext authContext) {
		this._DbContext = dbContext;
		this._AuthContext = authContext;
	}

	public async Task<Guid> EnqueueAsync<TPayload>(
		JobDefinition<TPayload> definition,
		TPayload payload,
		EnqueueOptions? options = null,
		CancellationToken cancellationToken = default
	) {
		JobEnqueuer._GuardDefinitionPolicy(definition);
		definition.ValidatePayload(payload);

		var item = new JobQueueItem {
			JobType = definition.JobType,
			Payload = JobJson.Serialize(payload),
			Priority = definition.Priority,
			MaxAttempts = definition.MaxAttempts,
			IdempotencyKey = options?.IdempotencyKey,
			// Provenance envelope (F15): the tenant is the trusted request identity, or the
			// explicit option for platform jobs that have no request tenant; the current
			// trace id is the correlation. Null for system-originated work without a tenant.
			TenantId = this._ResolveTenantId(options),
			ActorUserId = this._AuthContext.UserId,
			CorrelationId = Activity.Current?.Id
		};

		// Insert + NOTIFY must be one atomic unit: inside a caller-owned transaction
		// they join it (commit and wake happen together at the caller's commit);
		// with NO ambient transaction the enqueuer opens its own, so a NOTIFY
		// failure after the insert can never leave a durably-enqueued row whose
		// caller saw an exception (and would retry into a duplicate).
		var ownsTransaction = this._DbContext.Database.CurrentTransaction is null;

		if (ownsTransaction) {
			await using var transaction =
				await this._DbContext.Database.BeginTransactionAsync(cancellationToken);
			await this._InsertAndNotifyAsync(item, options?.Delay, cancellationToken);
			await transaction.CommitAsync(cancellationToken);
		} else {
			await this._InsertAndNotifyAsync(item, options?.Delay, cancellationToken);
		}

		if (item.Id is null) {
			throw new InvalidOperationException(
				"job_queue insert did not populate the database-generated id."
			);
		}

		return item.Id.Value;
	}

	private async Task _InsertAndNotifyAsync(
		JobQueueItem item,
		TimeSpan? delay,
		CancellationToken cancellationToken
	) {
		await this._DbContext.JobQueue.AddAsync(item, cancellationToken);
		await this._DbContext.SaveChangesAsync(cancellationToken);
		if (delay is { } wait) {
			// The due time is written by the database clock only (F11), in the insert's transaction.
			await this._DbContext.Database.ExecuteSqlAsync(
				$"UPDATE job_queue SET next_attempt_at = now() + make_interval(secs => {wait.TotalSeconds}) WHERE id = {item.Id}",
				cancellationToken
			);
		}

		// Transactional wake (§5.5): delivered at commit, never for a rolled-back
		// write. Empty payload — the processor queries for eligible rows anyway.
		// Harmless until 2C's JobQueueListener exists (unheard NOTIFYs are dropped;
		// the poll interval remains the correctness fallback).
		await this._DbContext.Database.ExecuteSqlAsync(
			$"SELECT pg_notify('job_queue', '')",
			cancellationToken
		);
	}

	// Defense-in-depth mirror of the §4.1 CHECK constraints, failing before SQL.
	private static void _GuardDefinitionPolicy<TPayload>(JobDefinition<TPayload> definition) {
		if (definition.MaxAttempts is < 1 or > 50) {
			throw new InvalidOperationException(
				$"Job '{definition.JobType}' MaxAttempts must be between 1 and 50."
			);
		}

		if (definition.Priority is < 0 or > 1000) {
			throw new InvalidOperationException(
				$"Job '{definition.JobType}' Priority must be between 0 and 1000."
			);
		}
	}

	// The option may only name a tenant when the request has none: a request tenant that
	// differs would scope the job to another tenant's data.
	private Guid? _ResolveTenantId(EnqueueOptions? options) {
		var requestTenantId = JobEnqueuer._ParseTenantId(this._AuthContext.TenantId);
		if (options?.TenantId is not Guid optionTenantId) {
			return requestTenantId;
		}

		if (requestTenantId is Guid current && current != optionTenantId) {
			throw new InvalidOperationException(
				"EnqueueOptions.TenantId differs from the request's tenant."
			);
		}

		return optionTenantId;
	}

	private static Guid? _ParseTenantId(string? tenantId) {
		if (string.IsNullOrEmpty(tenantId)) {
			return null;
		}

		return Guid.TryParse(tenantId, out var parsed) ? parsed : null;
	}
}
