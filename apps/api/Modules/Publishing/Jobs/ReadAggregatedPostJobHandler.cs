using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Modules.Aggregators.Webhooks;
using PublyApp.Api.Modules.Publishing.Providers;

namespace PublyApp.Api.Modules.Publishing.Jobs;

/// <summary>
/// The one safety read of a post whose final status never arrived. It never schedules another
/// read: whatever the aggregator says, or if it says nothing, the publication leaves "in progress".
/// </summary>
public sealed class ReadAggregatedPostJobHandler : IJobHandler {
	private readonly AppDbContext _Db;
	private readonly IAggregatedPublisher _Aggregated;
	private readonly AggregatedPublicationSettler _Settler;
	private readonly AggregatorWebhookRegistrar _Webhooks;

	public ReadAggregatedPostJobHandler(
		AppDbContext db,
		IAggregatedPublisher aggregated,
		AggregatedPublicationSettler settler,
		AggregatorWebhookRegistrar webhooks
	) {
		this._Db = db;
		this._Aggregated = aggregated;
		this._Settler = settler;
		this._Webhooks = webhooks;
	}

	public string JobType {
		get { return PublishingJobs.ReadAggregatedPostV1.JobType; }
	}

	public async Task<JobOutcome> HandleAsync(JobContext context, CancellationToken cancellationToken) {
		var payload = context.DeserializePayload<ReadAggregatedPostPayload>();
		var publication = await this._Db.Publication.AsNoTracking().SingleOrDefaultAsync(
			candidate => candidate.Id == payload.PublicationId && !candidate.IsDeleted, cancellationToken
		);
		if (publication is not { AggregatorKind: { } kind, AggregatorConnectionId: { } connectionId }
			|| !publication.AwaitsAggregator()
			|| publication.AggregatorPostId != payload.AggregatorPostId) {
			return new JobOutcome.Cancelled("publication_no_longer_awaits_this_post");
		}

		var result = await this._Aggregated.ReadStatusAsync(
			kind, connectionId, payload.AggregatorPostId, cancellationToken
		);
		await this._Settler.SettleAsync(
			payload.PublicationId, payload.AggregatorPostId, result, cancellationToken
		);
		if (result is not (PublishResult.Pending
			or PublishResult.Ambiguous { SpendsKey: false }
			or PublishResult.ConnectionFailure)) {
			// The post was settled there and nobody told us: its webhook may be switched off.
			await this._Webhooks.RepairAsync(connectionId, cancellationToken);
		}

		return JobOutcome.Succeeded;
	}

	/// <summary>Every attempt broke on our side: nobody else will settle the row, so the member decides.</summary>
	public Task OnTerminalFailureAsync(JobContext context, CancellationToken cancellationToken) {
		var payload = context.DeserializePayload<ReadAggregatedPostPayload>();
		// The attempt that broke may have left changes it could not save.
		this._Db.ChangeTracker.Clear();
		return this._Settler.SettleInTransactionAsync(
			payload.PublicationId,
			payload.AggregatorPostId,
			new PublishResult.Ambiguous(
				"the result of the post could not be read; check the page, then mark it published or retry"
			),
			cancellationToken
		);
	}
}
