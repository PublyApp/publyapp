using System.Net;
using System.Text.Json;

namespace PublyApp.Api.Modules.Aggregators.Fakes;

/// <summary>One account the fake aggregator lists.</summary>
public sealed record FakeAggregatorAccount(
	string Id,
	string Platform,
	string Handle,
	string? AvatarUrl = null
);

/// <summary>
/// In-process stand-in for the aggregator's HTTP API (the Zernio subset the slices use):
/// specs never touch the real network. Answers <c>GET /accounts</c> 200 for a key in
/// <see cref="ValidKeys"/>, 401 otherwise, and records every request's path and key.
/// </summary>
public sealed class FakeAggregatorServer : HttpMessageHandler {
	/// <summary>The one key the e2e stack's fake aggregator accepts (never a real key).</summary>
	public const string E2eValidKey = "sk_e2e_valid_0123456789abcdef";

	public System.Collections.Concurrent.ConcurrentBag<string> ValidKeys { get; } = [];

	public System.Collections.Concurrent.ConcurrentQueue<(string Path, string? Key)> Requests { get; } = new();

	public List<FakeAggregatorAccount> Accounts { get; } = [];

	// When set, every call answers this status instead (503 = down, 429 = limited).
	public HttpStatusCode? ForcedStatus { get; set; }

	protected override Task<HttpResponseMessage> SendAsync(
		HttpRequestMessage request,
		CancellationToken cancellationToken
	) {
		var key = request.Headers.Authorization?.Parameter;
		this.Requests.Enqueue((request.RequestUri?.AbsolutePath ?? string.Empty, key));
		var status = this.ForcedStatus
			?? (key is not null && this.ValidKeys.Contains(key) ? HttpStatusCode.OK : HttpStatusCode.Unauthorized);
		// Never echoes the key; a real aggregator may quote it, which the sanitiser covers.
		return Task.FromResult(new HttpResponseMessage(status) {
			Content = new StringContent(
				FakeAggregatorServer._Body(this.Accounts), System.Text.Encoding.UTF8, "application/json"
			),
		});
	}

	private static string _Body(List<FakeAggregatorAccount> accounts) {
		return JsonSerializer.Serialize(new {
			accounts = accounts.Select(account => new {
				_id = account.Id,
				platform = account.Platform,
				username = account.Handle,
				avatarUrl = account.AvatarUrl,
			}),
		});
	}
}
