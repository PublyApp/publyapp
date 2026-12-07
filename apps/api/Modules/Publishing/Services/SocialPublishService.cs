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

	// The write's route decides first: an aggregated write never reaches a native publisher (N9).
	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return request.DeliveryRoute == DeliveryRoute.Aggregator
			? this._Aggregated.ReconcileAsync(request, cancellationToken)
			: this._Adapters.Publisher(request.Provider).ReconcileAsync(request, cancellationToken);
	}

	public Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken) {
		return request.DeliveryRoute == DeliveryRoute.Aggregator
			? this._Aggregated.PublishAsync(request, cancellationToken)
			: this._Adapters.Publisher(request.Provider).PublishAsync(request, cancellationToken);
	}
}
