using System.Net;
using System.Text.Json;

using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Aggregators.Ports;

namespace PublyApp.Api.Modules.Aggregators.Fakes;

/// <summary>One account the fake aggregator lists.</summary>
public sealed record FakeAggregatorAccount(
	string Id,
	string Platform,
	string Handle,
	string? AvatarUrl = null,
	AggregatorAccountHealth Health = AggregatorAccountHealth.Usable
);

/// <summary>
/// In-process stand-in for the aggregator's HTTP API (the Zernio subset the slices use):
/// specs never touch the real network. Answers <c>GET /accounts</c> 200 for a key in
/// <see cref="ValidKeys"/>, 401 otherwise, and records every request's path and key.
/// <c>POST /posts</c> answers per <see cref="PostResponder"/>; by default it publishes and
/// replays the original post for a repeated <c>Idempotency-Key</c>, like the real service.
/// </summary>
public sealed class FakeAggregatorServer : HttpMessageHandler {
	/// <summary>The one key the e2e stack's fake aggregator accepts (never a real key).</summary>
	public const string E2eValidKey = "sk_e2e_valid_0123456789abcdef";

	public System.Collections.Concurrent.ConcurrentBag<string> ValidKeys { get; } = [];

	public System.Collections.Concurrent.ConcurrentQueue<(string Path, string? Key)> Requests { get; } = new();

	// Health maps to the Zernio v1 list fields: NeedsReconnection -> needsReconnection:true,
	// CannotPost -> enabled:false. The e2e fake lists one healthy and one broken page.
	public List<FakeAggregatorAccount> Accounts { get; } = [];

	// When set, every call answers this status instead (503 = down, 429 = limited).
	public HttpStatusCode? ForcedStatus { get; set; }

	/// <summary>Every <c>POST /posts</c> received: the idempotency key and the JSON body.</summary>
	public System.Collections.Concurrent.ConcurrentQueue<(string? IdempotencyKey, string Body)> Posts { get; } = new();

	/// <summary>Overrides the answer of a <c>POST /posts</c> (status, JSON body).</summary>
	public Func<(HttpStatusCode Status, string Json)>? PostResponder { get; set; }

	/// <summary>The webhooks this fake holds: id → what was asked for.</summary>
	public System.Collections.Concurrent.ConcurrentDictionary<string, JsonElement> Webhooks { get; } = new();

	/// <summary>When set, every webhook call answers this status and changes nothing.</summary>
	public HttpStatusCode? WebhookStatus { get; set; }

	/// <summary>Runs before a webhook call is answered, to hold it.</summary>
	public Func<Task>? BeforeWebhook { get; set; }

	/// <summary>Answers a <c>GET /posts/{id}</c> (id → status, JSON body); 404 when not set.</summary>
	public Func<string, (HttpStatusCode Status, string Json)>? GetPostResponder { get; set; }

	/// <summary>Runs before a <c>GET /posts/{id}</c> is answered, to hold it until its token is cancelled.</summary>
	public Func<CancellationToken, Task>? BeforeGetPost { get; set; }

	private readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> _Replays = new();

	protected override async Task<HttpResponseMessage> SendAsync(
		HttpRequestMessage request,
		CancellationToken cancellationToken
	) {
		var key = request.Headers.Authorization?.Parameter;
		this.Requests.Enqueue((request.RequestUri?.AbsolutePath ?? string.Empty, key));
		if (request.Method == HttpMethod.Post && request.RequestUri?.AbsolutePath.EndsWith("/posts", StringComparison.Ordinal) == true) {
			return await this._AnswerPostAsync(request, key, cancellationToken);
		}

		if (request.RequestUri?.AbsolutePath.EndsWith("/webhooks/settings", StringComparison.Ordinal) == true) {
			return await this._AnswerWebhookAsync(request, key, cancellationToken);
		}

		if (request.RequestUri?.AbsolutePath.Contains("/posts/", StringComparison.Ordinal) == true) {
			if (this.BeforeGetPost is { } before) {
				await before(cancellationToken);
			}

			var (code, json) = this.GetPostResponder?.Invoke(request.RequestUri.Segments[^1])
				?? (HttpStatusCode.NotFound, "{}");
			return JsonHttpResponse.Create((int)code, json);
		}

		var status = this.ForcedStatus
			?? (key is not null && this.ValidKeys.Contains(key) ? HttpStatusCode.OK : HttpStatusCode.Unauthorized);
		// Never echoes the key; a real aggregator may quote it, which the sanitiser covers.
		return new HttpResponseMessage(status) {
			Content = new StringContent(
				FakeAggregatorServer._Body(this.Accounts), System.Text.Encoding.UTF8, "application/json"
			),
		};
	}

	private async Task<HttpResponseMessage> _AnswerWebhookAsync(
		HttpRequestMessage request,
		string? key,
		CancellationToken cancellationToken
	) {
		if (this.BeforeWebhook is { } before) {
			await before();
		}

		if ((this.WebhookStatus ?? this.ForcedStatus) is { } forced) {
			return JsonHttpResponse.Create((int)forced, "{}");
		}

		if (key is null || !this.ValidKeys.Contains(key)) {
			return JsonHttpResponse.Create((int)HttpStatusCode.Unauthorized, "{}");
		}

		if (request.Method == HttpMethod.Get) {
			return JsonHttpResponse.Create(200, JsonSerializer.Serialize(new {
				webhooks = this.Webhooks.Select(hook => new {
					_id = hook.Key,
					url = hook.Value.GetProperty("url").GetString(),
					isActive = hook.Value.GetProperty("isActive").GetBoolean(),
				}),
			}));
		}

		if (request.Method == HttpMethod.Delete) {
			var gone = request.RequestUri?.Query["?webhookId=".Length..] ?? string.Empty;
			return JsonHttpResponse.Create(this.Webhooks.TryRemove(gone, out _) ? 200 : 404, "{}");
		}

		var settings = JsonElement.Parse(
			request.Content is null ? "{}" : await request.Content.ReadAsStringAsync(cancellationToken)
		);
		var id = settings.TryGetProperty("webhookId", out var named) ? named.GetString() : null;
		if (id is not null && !this.Webhooks.ContainsKey(id)) {
			return JsonHttpResponse.Create((int)HttpStatusCode.NotFound, "{}");
		}

		id ??= $"wh-{Guid.NewGuid():N}";
		this.Webhooks[id] = settings;
		return JsonHttpResponse.Create(200, JsonSerializer.Serialize(new { success = true, webhook = new { _id = id } }));
	}

	private async Task<HttpResponseMessage> _AnswerPostAsync(
		HttpRequestMessage request,
		string? key,
		CancellationToken cancellationToken
	) {
		var body = request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
		var idempotencyKey = request.Headers.TryGetValues("Idempotency-Key", out var values) ? values.FirstOrDefault() : null;
		this.Posts.Enqueue((idempotencyKey, body));
		if (this.ForcedStatus is { } forced) {
			return JsonHttpResponse.Create((int)forced, "{}");
		}

		if (key is null || !this.ValidKeys.Contains(key)) {
			return JsonHttpResponse.Create((int)HttpStatusCode.Unauthorized, "{}");
		}

		if (this.PostResponder is { } responder) {
			var (status, json) = responder();
			return JsonHttpResponse.Create((int)status, json);
		}

		if (idempotencyKey is not null && this._Replays.TryGetValue(idempotencyKey, out var original)) {
			return JsonHttpResponse.Create((int)HttpStatusCode.OK, original);
		}

		var id = $"post-{Guid.NewGuid():N}";
		var published = JsonSerializer.Serialize(new {
			post = new {
				_id = id,
				// What the post says now: a replay returns the ORIGINAL text.
				content = JsonElement.Parse(body).GetProperty("content").GetString(),
				status = "published",
				platforms = new[] { new {
					platform = "facebook",
					status = "published",
					platformPostId = $"fb-{id}",
					platformPostUrl = $"https://facebook.example/{id}",
				} },
			},
		});
		if (idempotencyKey is not null) {
			this._Replays[idempotencyKey] = published;
		}

		return JsonHttpResponse.Create((int)HttpStatusCode.Created, published);
	}

	private static string _Body(List<FakeAggregatorAccount> accounts) {
		return JsonSerializer.Serialize(new {
			accounts = accounts.Select(account => new {
				_id = account.Id,
				platform = account.Platform,
				username = account.Handle,
				avatarUrl = account.AvatarUrl,
				needsReconnection = account.Health == AggregatorAccountHealth.NeedsReconnection,
				enabled = account.Health != AggregatorAccountHealth.CannotPost,
			}),
		});
	}
}
