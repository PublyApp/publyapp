using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Adapters;
using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Publishing.Services;

/// <summary>
/// The service the publish job calls (#2528): picks the one <c>ISocialPublisher</c> the
/// registry holds for the request's network (#2509), so no network name is hard-coded
/// here, and forwards the call to it.
/// </summary>
[Service(ServiceLifetime.Scoped)]
public sealed class SocialPublishService : ISocialPublishService {
	private readonly ISocialAdapterRegistry _Adapters;
	private readonly IAggregatedPublisher _Aggregated;

	public SocialPublishService(ISocialAdapterRegistry adapters, IAggregatedPublisher aggregated) {
		this._Adapters = adapters;
		this._Aggregated = aggregated;
	}

	// An aggregated write is served by the aggregator; a native one needs a registered publisher.
	public bool IsSupported(SocialProvider provider, DeliveryRoute route) {
		return route == DeliveryRoute.Aggregator || this._Adapters.Supports(provider);
	}

	// The write's route decides first: an aggregated write never reaches a native publisher (N9).
	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		if (request.DeliveryRoute == DeliveryRoute.Aggregator) {
			return this._Aggregated.ReconcileAsync(request, cancellationToken);
		}

		return this._Adapters.Supports(request.Provider)
			? this._Adapters.Publisher(request.Provider).ReconcileAsync(request, cancellationToken)
			: Task.FromResult<ReconcileResult>(new ReconcileResult.NeedsReview(
				"no native integration for this network"
			));
	}

	public Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken) {
		if (request.DeliveryRoute == DeliveryRoute.Aggregator) {
			return this._Aggregated.PublishAsync(request, cancellationToken);
		}

		return this._Adapters.Supports(request.Provider)
			? this._Adapters.Publisher(request.Provider).PublishAsync(request, cancellationToken)
			: Task.FromResult<PublishResult>(new PublishResult.NotSupported(
				"no native integration for this network"
			));
	}
}
