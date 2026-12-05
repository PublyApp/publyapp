namespace PublyApp.Api.Lib.Testing.Fakes;

/// <summary>
/// Test <see cref="HttpMessageHandler"/> whose response is supplied per request, so a
/// spec can exercise the real HTTP pipeline without a network call.
/// </summary>
public sealed class StubHttpMessageHandler : HttpMessageHandler {
	private readonly Func<HttpRequestMessage, HttpResponseMessage> _Responder;

	public StubHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) {
		this._Responder = responder;
	}

	protected override Task<HttpResponseMessage> SendAsync(
		HttpRequestMessage request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult(this._Responder(request));
	}
}
