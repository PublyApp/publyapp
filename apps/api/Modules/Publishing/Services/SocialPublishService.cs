using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Adapters;

namespace PublyApp.Api.Modules.Publishing.Services;

/// <summary>
/// The service the publish job calls (#2528): picks the one <c>ISocialPublisher</c> the
/// registry holds for the request's network (#2509), so no network name is hard-coded
/// here, and forwards the call to it.
/// </summary>
[Service(ServiceLifetime.Singleton)]
public sealed class SocialPublishService : ISocialPublishService {
	private readonly ISocialAdapterRegistry _Adapters;

	public SocialPublishService(ISocialAdapterRegistry adapters) {
		this._Adapters = adapters;
	}

	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return this._Adapters.Publisher(request.Provider).ReconcileAsync(request, cancellationToken);
	}

	public Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken) {
		return this._Adapters.Publisher(request.Provider).PublishAsync(request, cancellationToken);
	}
}
