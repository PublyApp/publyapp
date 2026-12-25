using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Providers;

namespace PublyApp.Api.Lib.Testing.Fakes;

/// <summary>The aggregated publisher of a spec that only sends native writes: any call is a bug.</summary>
public sealed class UnusedAggregatedPublisher : IAggregatedPublisher {
	public Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken) {
		throw new InvalidOperationException("a native write must not reach the aggregated publisher");
	}

	public Task<PublishResult> ReadStatusAsync(
		AggregatorKind kind, Guid connectionId, string aggregatorPostId, CancellationToken cancellationToken
	) {
		throw new InvalidOperationException("a native write must not reach the aggregated publisher");
	}

	public Task<ReconcileResult> ReconcileAsync(ReconcileRequest request, CancellationToken cancellationToken) {
		throw new InvalidOperationException("a native write must not reach the aggregated publisher");
	}
}
