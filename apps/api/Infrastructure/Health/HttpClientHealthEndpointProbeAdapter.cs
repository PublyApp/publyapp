namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// The HTTP adapter for <see cref="IHealthEndpointProbe"/>: one GET, 2xx means ready.
/// A refused connection, a timeout or any non-2xx answer means unhealthy — never an
/// exception out of the healthcheck process. The optional handler exists so the spec can
/// drive every branch without binding a socket.
/// </summary>
public sealed class HttpClientHealthEndpointProbeAdapter : IHealthEndpointProbe, IDisposable {
	// Keep strictly below the container healthcheck timeout (5s) so a slow readiness answer
	// still exits 1 cleanly instead of being killed by the runtime before the probe returns.
	private static readonly TimeSpan _ProbeTimeout = TimeSpan.FromSeconds(3);

	private readonly HttpClient _HttpClient;

	public HttpClientHealthEndpointProbeAdapter(HttpMessageHandler? handler = null) {
		this._HttpClient = handler is null
			? new HttpClient()
			: new HttpClient(handler, disposeHandler: false);
		this._HttpClient.Timeout = HttpClientHealthEndpointProbeAdapter._ProbeTimeout;
	}

	public async Task<bool> IsHealthyAsync(string url, CancellationToken cancellationToken) {
		try {
			using var response = await this._HttpClient.GetAsync(url, cancellationToken);
			return response.IsSuccessStatusCode;
		} catch (HttpRequestException) {
			return false;
		} catch (TaskCanceledException) {
			// Covers both the HttpClient timeout and a cancelled probe.
			return false;
		}
	}

	public void Dispose() {
		this._HttpClient.Dispose();
	}
}
