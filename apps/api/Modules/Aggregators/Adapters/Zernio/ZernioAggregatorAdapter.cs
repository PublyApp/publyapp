using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Lib;

namespace PublyApp.Api.Modules.Aggregators.Adapters.Zernio;

/// <summary>
/// The only place that knows Zernio's URLs and answers. The base URL is fixed in code (no
/// user-supplied host), and the key is sent as a bearer header only, never logged or echoed.
/// </summary>
public sealed class ZernioAggregatorAdapter : IAggregatorAdapter {
	public const string HttpClientName = "Aggregator-zernio";
	public const string BaseUrl = "https://zernio.com/api/v1/";
	private const string _Name = "Zernio";
	private const string _WebhookPath = "webhooks/settings";

	private readonly IHttpClientFactory _HttpClientFactory;

	public ZernioAggregatorAdapter(IHttpClientFactory httpClientFactory) {
		this._HttpClientFactory = httpClientFactory;
	}

	public AggregatorKind Kind {
		get { return AggregatorKind.Zernio; }
	}

	public AggregatorTraits Traits {
		get { return new(TimeSpan.FromHours(24)); }
	}

	public AggregatorMetadata Describe() {
		return new AggregatorMetadata(
			ZernioAggregatorAdapter._Name,
			"https://docs.zernio.com/quickstart",
			["facebook", "instagram"]
		);
	}

	public async Task<KeyCheck> CheckKeyAsync(string apiKey, CancellationToken cancellationToken) {
		var client = this._HttpClientFactory.CreateClient(ZernioAggregatorAdapter.HttpClientName);
		using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(new Uri(ZernioAggregatorAdapter.BaseUrl), "accounts"));
		request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", apiKey);
		try {
			using var response = await client.SendAsync(request, cancellationToken);
			return ZernioAggregatorAdapter._Classify((int)response.StatusCode);
		} catch (HttpRequestException) {
			return ZernioAggregatorAdapter._Unreachable();
		} catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
			return ZernioAggregatorAdapter._Unreachable();
		}
	}

	public async Task<ListedAccounts> ListAccountsAsync(
		string apiKey,
		CancellationToken cancellationToken
	) {
		var client = this._HttpClientFactory.CreateClient(ZernioAggregatorAdapter.HttpClientName);
		using var request = new HttpRequestMessage(
			HttpMethod.Get, new Uri(new Uri(ZernioAggregatorAdapter.BaseUrl), "accounts")
		);
		request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue(
			"Bearer", apiKey
		);
		try {
			using var response = await client.SendAsync(request, cancellationToken);
			var status = (int)response.StatusCode;
			if (status is 401 or 403) {
				return new ListedAccounts.Rejected(
					$"{ZernioAggregatorAdapter._Name} refused this key. Check it and paste it again."
				);
			}

			if (status is < 200 or >= 300) {
				return ZernioAggregatorAdapter._UnreachableAccounts();
			}

			var body = await response.Content.ReadAsStringAsync(cancellationToken);
			return ZernioAggregatorAdapter.ParseAccounts(body);
		} catch (HttpRequestException) {
			return ZernioAggregatorAdapter._UnreachableAccounts();
		} catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
			return ZernioAggregatorAdapter._UnreachableAccounts();
		}
	}

	public async Task<AggregatorPostResult> PublishAsync(
		AggregatorPublishCall call,
		CancellationToken cancellationToken
	) {
		var client = this._HttpClientFactory.CreateClient(ZernioAggregatorAdapter.HttpClientName);
		using var request = new HttpRequestMessage(
			HttpMethod.Post, new Uri(new Uri(ZernioAggregatorAdapter.BaseUrl), "posts")
		) {
			Content = new StringContent(
				JsonSerializer.Serialize(new {
					content = call.Content,
					platforms = new[] { new { platform = call.Platform, accountId = call.AggregatorAccountId } },
					publishNow = true,
					// Webhook correlation survives a crash before aggregator_post_id is stored.
					metadata = new { publicationId = call.PublicationId },
				}),
				Encoding.UTF8,
				"application/json"
			),
		};
		request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", call.ApiKey);
		request.Headers.Add("Idempotency-Key", call.IdempotencyKey);
		try {
			using var response = await client.SendAsync(request, cancellationToken);
			var body = await response.Content.ReadAsStringAsync(cancellationToken);
			return ZernioAggregatorAdapter.ClassifyPost(
				(int)response.StatusCode, body, RetryAfterDelay.FromHeader(response), call.Content
			);
		} catch (HttpRequestException) {
			return ZernioAggregatorAdapter._MayHaveLanded("network error while sending the post");
		} catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
			return ZernioAggregatorAdapter._MayHaveLanded("did not answer in time");
		}
	}

	public async Task<AggregatorPostResult> GetPostAsync(
		string apiKey,
		string postId,
		CancellationToken cancellationToken
	) {
		var answer = await this._SendAsync(
			HttpMethod.Get, $"posts/{Uri.EscapeDataString(postId)}", apiKey, null, cancellationToken
		);
		if (answer is not { } read) {
			return ZernioAggregatorAdapter._MayHaveLanded("could not be reached to confirm the post");
		}

		return read.Status switch {
			200 => ZernioAggregatorAdapter._ReadPost(
				ZernioAggregatorAdapter._Post(ZernioAggregatorAdapter._Parse(read.Body)), null
			),
			// About the key, not the post: the same words as when a publish is refused.
			401 or 402 => ZernioAggregatorAdapter.ClassifyPost(read.Status, read.Body, null),
			404 => ZernioAggregatorAdapter._MayHaveLanded("no longer has this post; check the page"),
			_ => ZernioAggregatorAdapter._MayHaveLanded("could not confirm the post; check the page"),
		};
	}

	/// <summary>One authorised call; null when no answer came back.</summary>
	private async Task<(int Status, string Body)?> _SendAsync(
		HttpMethod method,
		string path,
		string apiKey,
		object? body,
		CancellationToken cancellationToken
	) {
		var client = this._HttpClientFactory.CreateClient(ZernioAggregatorAdapter.HttpClientName);
		using var request = new HttpRequestMessage(
			method, new Uri(new Uri(ZernioAggregatorAdapter.BaseUrl), path)
		);
		request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", apiKey);
		if (body is not null) {
			request.Content = JsonContent.Create(body);
		}

		try {
			using var response = await client.SendAsync(request, cancellationToken);
			return ((int)response.StatusCode, await response.Content.ReadAsStringAsync(cancellationToken));
		} catch (HttpRequestException) {
			return null;
		} catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
			return null;
		}
	}

	public async Task<WebhookRegistration> RegisterWebhookAsync(
		AggregatorWebhookCall call,
		CancellationToken cancellationToken
	) {
		var listed = await this._SendAsync(
			HttpMethod.Get, ZernioAggregatorAdapter._WebhookPath, call.ApiKey, null, cancellationToken
		);
		if (listed is not { Status: 200 } list) {
			return new WebhookRegistration.Refused(ZernioAggregatorAdapter._WebhookFailure(listed?.Status));
		}

		var webhookAtUrl = ZernioAggregatorAdapter._WebhookFor(call.Url, list.Body);
		var known = ZernioAggregatorAdapter._String(webhookAtUrl, "_id");
		if (call.OnlyIfOff && known is not null && ZernioAggregatorAdapter._Flag(webhookAtUrl, "isActive") == true) {
			return new WebhookRegistration.Registered(known);
		}

		var settings = new Dictionary<string, object> {
			["name"] = "PublyApp",
			["url"] = call.Url,
			["secret"] = call.Secret,
			// One platform per post: the per-platform events are the result of the whole post.
			["events"] = new[] { "post.platform.published", "post.platform.failed", "post.cancelled" },
			["isActive"] = true,
		};
		if (known is not null) {
			settings["webhookId"] = known;
		}

		var answer = await this._SendAsync(
			known is null ? HttpMethod.Post : HttpMethod.Put,
			ZernioAggregatorAdapter._WebhookPath,
			call.ApiKey,
			settings,
			cancellationToken
		);
		if (answer is not { Status: 200 or 201 } done) {
			return new WebhookRegistration.Refused(ZernioAggregatorAdapter._WebhookFailure(answer?.Status));
		}

		var webhook = ZernioAggregatorAdapter._Object(ZernioAggregatorAdapter._Parse(done.Body), "webhook");
		return ZernioAggregatorAdapter._String(webhook, "_id") is { } id
			? new WebhookRegistration.Registered(id)
			: new WebhookRegistration.Refused(AggregatorWebhookFailure.Refused);
	}

	public async Task<AggregatorWebhookFailure?> UnregisterWebhookAsync(
		string apiKey,
		string webhookId,
		CancellationToken cancellationToken
	) {
		var answer = await this._SendAsync(
			HttpMethod.Delete,
			$"{ZernioAggregatorAdapter._WebhookPath}?webhookId={Uri.EscapeDataString(webhookId)}",
			apiKey,
			null,
			cancellationToken
		);
		return answer is { Status: 200 or 204 or 404 }
			? null
			: ZernioAggregatorAdapter._WebhookFailure(answer?.Status);
	}

	private static JsonElement _WebhookFor(string url, string body) {
		var webhooks = ZernioAggregatorAdapter._Object(ZernioAggregatorAdapter._Parse(body), "webhooks");
		return webhooks.ValueKind != JsonValueKind.Array
			? default
			: webhooks.EnumerateArray().FirstOrDefault(
				webhook => ZernioAggregatorAdapter._String(webhook, "url") == url
					&& ZernioAggregatorAdapter._String(webhook, "_id") is not null
			);
	}

	private static AggregatorWebhookFailure _WebhookFailure(int? status) {
		return status switch {
			401 => AggregatorWebhookFailure.KeyRefused,
			402 => AggregatorWebhookFailure.PlanBlocked,
			403 => AggregatorWebhookFailure.NotAllowed,
			null or 429 or >= 500 => AggregatorWebhookFailure.Unreachable,
			_ => AggregatorWebhookFailure.Refused,
		};
	}

	// Lowercase hex HMAC-SHA256 of the raw body (https://docs.zernio.com/webhooks).
	public bool VerifyWebhook(ReadOnlySpan<byte> rawBody, IHeaderDictionary headers, string secret) {
		var expected = Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), rawBody));
		return CryptographicOperations.FixedTimeEquals(
			Encoding.UTF8.GetBytes(expected),
			Encoding.UTF8.GetBytes(headers["X-Zernio-Signature"].ToString())
		);
	}

	/// <summary>
	/// We send one platform per post, so its platform event is the post's final status. In an
	/// event the post id is <c>post.id</c> and the link <c>publishedUrl</c>, unlike in the API.
	/// </summary>
	public AggregatorEvent? ParseWebhook(ReadOnlySpan<byte> rawBody) {
		var root = ZernioAggregatorAdapter._Parse(Encoding.UTF8.GetString(rawBody));
		var post = ZernioAggregatorAdapter._Object(root, "post");
		if (ZernioAggregatorAdapter._String(post, "id") is not { } postId
			|| ZernioAggregatorAdapter._Flag(root, "test") == true
			|| ZernioAggregatorAdapter._ReadEvent(root, postId) is not { } result) {
			return null;
		}

		var publication = ZernioAggregatorAdapter._String(
			ZernioAggregatorAdapter._Object(post, "metadata"), "publicationId"
		);
		return new AggregatorEvent(
			postId, Guid.TryParse(publication, out var publicationId) ? publicationId : null, result
		);
	}

	private static AggregatorPostResult? _ReadEvent(JsonElement root, string postId) {
		var platform = ZernioAggregatorAdapter._Object(root, "platform");
		return ZernioAggregatorAdapter._String(root, "event") switch {
			"post.platform.published" when ZernioAggregatorAdapter._String(platform, "platformPostId") is { } id
				=> new AggregatorPostResult.Published(
					postId, id, ZernioAggregatorAdapter._String(platform, "publishedUrl") ?? string.Empty
				),
			"post.platform.failed" => ZernioAggregatorAdapter._PlatformFailed(platform, null),
			"post.cancelled" => ZernioAggregatorAdapter._Cancelled(),
			_ => null,
		};
	}

	/// <summary>
	/// Maps one answer of <c>POST /posts</c> to a neutral result. A timed-out or 5xx write
	/// may have succeeded, so it is never reported as a plain failure.
	/// </summary>
	internal static AggregatorPostResult ClassifyPost(
		int status,
		string body,
		TimeSpan? retryAfter,
		string? sentContent = null
	) {
		var root = ZernioAggregatorAdapter._Parse(body);
		if (status is 200 or 201 or 207) {
			// A 200 replays the ORIGINAL post: an edited text is not this publication's success.
			var post = ZernioAggregatorAdapter._Post(root);
			var result = ZernioAggregatorAdapter._ReadPost(post, retryAfter);
			return status == 200 && result is AggregatorPostResult.Published or AggregatorPostResult.Pending
				&& ZernioAggregatorAdapter._String(post, "content") is { } replayed
				&& TextCounter.Normalize(replayed).Trim() != TextCounter.Normalize(sentContent ?? string.Empty).Trim()
				? new AggregatorPostResult.Failed(
					AggregatorErrorCategory.ReplayDiffers,
					$"{ZernioAggregatorAdapter._Name} already holds an earlier version of this post; check the page"
				)
				: result;
		}

		var failure = (AggregatorErrorCategory category, string cause) =>
			new AggregatorPostResult.Failed(category, $"{ZernioAggregatorAdapter._Name} {cause}", retryAfter);
		var code = (ZernioAggregatorAdapter._String(root, "code")
			?? ZernioAggregatorAdapter._String(root, "error") ?? string.Empty).ToUpperInvariant();
		return status switch {
			401 => failure(AggregatorErrorCategory.KeyRejected, "key rejected; update it in Integrations"),
			402 => failure(AggregatorErrorCategory.PlanLimit, "plan limit reached; upgrade or remove accounts there"),
			403 when code.Contains("PROFILE_OVER_LIMIT", StringComparison.Ordinal)
				=> failure(AggregatorErrorCategory.PlanLimit, "plan limit reached; upgrade or remove accounts there"),
			403 => failure(AggregatorErrorCategory.AccountProblem, "account is disconnected or not allowed to post"),
			400 => failure(AggregatorErrorCategory.ContentRejected, "refused the post"),
			// The error code decides first: idempotency_conflict is never a content duplicate.
			409 when !code.Contains("IDEMPOTENCY_CONFLICT", StringComparison.Ordinal)
				&& ZernioAggregatorAdapter._String(root, "existingPostId") is not null
				=> failure(AggregatorErrorCategory.DuplicateContent, "already received this exact post for this account in the last 24 hours"),
			// Zernio may have saved the post despite a timeout, a 5xx or an unexpected 2xx/3xx.
			409 or 408 or < 400 or >= 500 => failure(AggregatorErrorCategory.WriteMayHaveLanded, "is still processing or did not confirm the post"),
			_ => failure(AggregatorErrorCategory.Transient, "could not take the post now; try again shortly"),
		};
	}

	// The one place that unwraps the answer envelope: the post sits under "post" or is the root.
	private static JsonElement _Post(JsonElement root) {
		return root.ValueKind == JsonValueKind.Object && root.TryGetProperty("post", out var inner) ? inner : root;
	}

	private static AggregatorPostResult _ReadPost(JsonElement post, TimeSpan? retryAfter) {
		var platform = post.ValueKind == JsonValueKind.Object
			&& post.TryGetProperty("platforms", out var platforms)
			&& platforms.ValueKind == JsonValueKind.Array
			&& platforms.GetArrayLength() > 0
			? platforms[0]
			: default;
		var state = ZernioAggregatorAdapter._String(platform, "status");
		if (state == "published") {
			var postId = ZernioAggregatorAdapter._String(post, "_id");
			var platformPostId = ZernioAggregatorAdapter._String(platform, "platformPostId");
			// No platform id = malformed: the aggregator's own id is not a platform record id.
			if (platformPostId is null || postId is null) {
				return ZernioAggregatorAdapter._MayHaveLanded("did not identify the published post");
			}

			return new AggregatorPostResult.Published(
				postId,
				platformPostId,
				ZernioAggregatorAdapter._String(platform, "platformPostUrl") ?? string.Empty
			);
		}

		if (state == "failed") {
			// Only a "failed" POST is terminal; in any other state Zernio may still send it.
			return ZernioAggregatorAdapter._PlatformFailed(
				platform,
				retryAfter,
				spendsKey: ZernioAggregatorAdapter._String(post, "status") == "failed"
					&& (ZernioAggregatorAdapter._RefusedOnItsOnlyTry(platform)
						|| ZernioAggregatorAdapter._FailedCategory(platform) == AggregatorErrorCategory.WriteMayHaveLanded)
			);
		}

		if (state == "cancelled") {
			return ZernioAggregatorAdapter._Cancelled();
		}

		if (state is "pending" or "processing" or "uploading"
			&& ZernioAggregatorAdapter._String(post, "_id") is { } pendingId) {
			return new AggregatorPostResult.Pending(
				pendingId,
				$"{ZernioAggregatorAdapter._Name} has not confirmed the post yet; check the page, then mark it published or retry"
			);
		}

		// Unreadable: the post may still go out, so never resend blindly.
		return ZernioAggregatorAdapter._MayHaveLanded("has not confirmed the post yet");
	}

	// The same words and category whether the failure came in an answer or in an event.
	private static AggregatorPostResult.Failed _PlatformFailed(
		JsonElement platform, TimeSpan? retryAfter, bool spendsKey = false
	) {
		// The API and the events name the platform's own message differently. With none, the cause is
		// a stable key the client words (never an English sentence).
		var message = ZernioAggregatorAdapter._String(platform, "errorMessage")
			?? ZernioAggregatorAdapter._String(platform, "error");
		return new AggregatorPostResult.Failed(
			ZernioAggregatorAdapter._FailedCategory(platform),
			message is null
				? ZernioAggregatorAdapter._WhyWithoutMessage(platform)
				: $"{ZernioAggregatorAdapter._Name} could not publish the post: {message}",
			retryAfter,
			spendsKey
		);
	}

	// The category describes the last try only: an earlier one may have put the post online and
	// lost the answer. Every other category, throttling and spam blocks included, can also come
	// after the platform took the post.
	private static bool _RefusedOnItsOnlyTry(JsonElement platform) {
		return ZernioAggregatorAdapter._String(platform, "errorCategory")
				is "auth_expired" or "account_issue" or "user_content" or "platform_rejected" or "quota_exhausted"
			&& ZernioAggregatorAdapter._Count(platform, "publishAttempts") == 1
			&& ZernioAggregatorAdapter._Count(platform, "publishRetries") is null or 0;
	}

	private static int? _Count(JsonElement element, string property) {
		return element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value)
			// A count that cannot be read is not "none".
			? value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var count) ? count : -1
			: null;
	}

	private static AggregatorPostResult.Failed _Cancelled() {
		return ZernioAggregatorAdapter._MayHaveLanded("cancelled the post; check the page before sending it again");
	}

	private static JsonElement _Object(JsonElement element, string property) {
		return element.ValueKind == JsonValueKind.Object
			&& element.TryGetProperty(property, out var value) ? value : default;
	}

	// Zernio's per-platform errorCategory, folded into the neutral categories. A rate limit, a spam
	// block, an error on either side or an unrecognised category does not prove the post is offline.
	// Nor does a content or quota refusal after more than one Zernio try: the category describes the
	// last try only, an earlier one may be online. A count that is missing reads as a single try.
	private static AggregatorErrorCategory _FailedCategory(JsonElement platform) {
		return ZernioAggregatorAdapter._String(platform, "errorCategory") switch {
			"auth_expired" or "account_issue" => AggregatorErrorCategory.AccountProblem,
			"user_content" or "platform_rejected" when ZernioAggregatorAdapter._TriedMoreThanOnce(platform)
				=> AggregatorErrorCategory.WriteMayHaveLanded,
			"quota_exhausted" when ZernioAggregatorAdapter._TriedMoreThanOnce(platform)
				=> AggregatorErrorCategory.WriteMayHaveLanded,
			"user_content" or "platform_rejected" => AggregatorErrorCategory.ContentRejected,
			"quota_exhausted" => AggregatorErrorCategory.Transient,
			_ => AggregatorErrorCategory.WriteMayHaveLanded,
		};
	}

	private static bool _TriedMoreThanOnce(JsonElement platform) {
		var attempts = ZernioAggregatorAdapter._Count(platform, "publishAttempts");
		var retries = ZernioAggregatorAdapter._Count(platform, "publishRetries");
		return attempts is not null and not 1 || retries is not null and not 0;
	}

	private static string _WhyWithoutMessage(JsonElement platform) {
		return ZernioAggregatorAdapter._String(platform, "errorCategory") switch {
			"auth_expired" or "account_issue" => AggregatorFailureKeys.AccountMustReconnect,
			"user_content" or "platform_rejected" => AggregatorFailureKeys.ContentRefused,
			"quota_exhausted" => AggregatorFailureKeys.QuotaExhausted,
			"platform_rate_limit" => AggregatorFailureKeys.RateLimit,
			"user_abuse" => AggregatorFailureKeys.Spam,
			"platform_error" => AggregatorFailureKeys.PlatformError,
			"system_error" => AggregatorFailureKeys.SystemError,
			_ => AggregatorFailureKeys.NoReason,
		};
	}

	private static AggregatorPostResult.Failed _MayHaveLanded(string cause) {
		return new AggregatorPostResult.Failed(
			AggregatorErrorCategory.WriteMayHaveLanded, $"{ZernioAggregatorAdapter._Name} {cause}"
		);
	}

	private static JsonElement _Parse(string body) {
		try {
			using var document = JsonDocument.Parse(body);
			return document.RootElement.Clone();
		} catch (JsonException) {
			return default;
		}
	}

	/// <summary>Malformed input is a typed failure, never an empty import list.</summary>
	internal static ListedAccounts ParseAccounts(string body) {
		var root = ZernioAggregatorAdapter._Parse(body);
		if (root.ValueKind != JsonValueKind.Object
			|| !root.TryGetProperty("accounts", out var accounts)
			|| accounts.ValueKind != JsonValueKind.Array) {
			return ZernioAggregatorAdapter._MalformedAccounts();
		}

		var listed = new List<ListedAccount>();
		foreach (var account in accounts.EnumerateArray()) {
			if (account.ValueKind != JsonValueKind.Object) {
				return ZernioAggregatorAdapter._MalformedAccounts();
			}

			var id = ZernioAggregatorAdapter._String(account, "_id");
			var platform = ZernioAggregatorAdapter._String(account, "platform");
			if (id is null || platform is null) {
				// A row without its identity is a provider failure, not "no accounts".
				return ZernioAggregatorAdapter._MalformedAccounts();
			}

			listed.Add(new ListedAccount(
				id,
				platform.ToLowerInvariant(),
				ZernioAggregatorAdapter._String(account, "username")
					?? ZernioAggregatorAdapter._String(account, "displayName")
					?? id,
				ZernioAggregatorAdapter._String(account, "avatarUrl")
					?? ZernioAggregatorAdapter._String(account, "avatar"),
				ZernioAggregatorAdapter._Health(account)
			));
		}

		return new ListedAccounts.Success(listed);
	}

	// v1 list. needsReconnection: "True when the platform reported the stored OAuth token as dead"
	// (https://docs.zernio.com/accounts/list-accounts.md). enabled=false: "They cannot be posted to
	// (ACCOUNT_NOT_ENABLED_FOR_POSTING)" (same page). isActive has no description there, so it is
	// ignored. A missing, null or non-boolean field counts as usable, never as an error.
	private static AggregatorAccountHealth _Health(JsonElement account) {
		if (ZernioAggregatorAdapter._Flag(account, "needsReconnection") == true) {
			return AggregatorAccountHealth.NeedsReconnection;
		}

		return ZernioAggregatorAdapter._Flag(account, "enabled") == false
			? AggregatorAccountHealth.CannotPost
			: AggregatorAccountHealth.Usable;
	}

	private static bool? _Flag(JsonElement account, string property) {
		return account.ValueKind == JsonValueKind.Object
			&& account.TryGetProperty(property, out var value)
			&& value.ValueKind is JsonValueKind.True or JsonValueKind.False
			? value.ValueKind == JsonValueKind.True
			: null;
	}

	private static string? _String(JsonElement element, string property) {
		return element.ValueKind == JsonValueKind.Object
			&& element.TryGetProperty(property, out var value)
			&& value.ValueKind == JsonValueKind.String
			&& !string.IsNullOrWhiteSpace(value.GetString())
			? value.GetString()
			: null;
	}

	private static ListedAccounts.Unreachable _UnreachableAccounts() {
		return new ListedAccounts.Unreachable(
			$"{ZernioAggregatorAdapter._Name} could not be reached. Try again shortly."
		);
	}

	private static ListedAccounts.Malformed _MalformedAccounts() {
		return new ListedAccounts.Malformed(
			$"{ZernioAggregatorAdapter._Name} returned an unexpected answer. Try again shortly."
		);
	}

	private static KeyCheck _Classify(int status) {
		if (status is >= 200 and < 300) {
			return new KeyCheck.Valid();
		}

		if (status is 401 or 403) {
			return new KeyCheck.Rejected($"{ZernioAggregatorAdapter._Name} refused this key. Check it and paste it again.");
		}

		return ZernioAggregatorAdapter._Unreachable();
	}

	private static KeyCheck.Unreachable _Unreachable() {
		return new KeyCheck.Unreachable(
			$"{ZernioAggregatorAdapter._Name} could not be reached. Nothing was stored; try again shortly."
		);
	}
}
