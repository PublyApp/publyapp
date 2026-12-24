using PublyApp.Api.Modules.Aggregators.Ports;

namespace PublyApp.Api.Modules.Publishing.Providers;

/// <summary>
/// The publish half of the aggregator route (#2343), beside the native publisher table and
/// never in it: the write's route picks between them, so a native and an aggregated
/// publisher for one network can coexist.
/// </summary>
public interface IAggregatedPublisher {
	Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken);

	Task<ReconcileResult> ReconcileAsync(ReconcileRequest request, CancellationToken cancellationToken);

	/// <summary>Reads where an accepted post stands; when nobody can tell, the answer is Ambiguous.</summary>
	Task<PublishResult> ReadStatusAsync(
		AggregatorKind kind,
		Guid connectionId,
		string aggregatorPostId,
		CancellationToken cancellationToken
	);
}
