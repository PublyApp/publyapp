using System.Text.Json;

using PublyApp.Api.Modules.Aggregators.Ports;

namespace PublyApp.Api.Modules.Aggregators.Adapters.Zernio;

/// <summary>
/// The only place that knows Zernio's URLs and answers. The base URL is fixed in code (no
/// user-supplied host), and the key is sent as a bearer header only, never logged or echoed.
/// </summary>
public sealed class ZernioAggregatorAdapter : IAggregatorAdapter {
	public const string HttpClientName = "Aggregator-zernio";
	public const string BaseUrl = "https://zernio.com/api/v1/";
	private const string _Name = "Zernio";

	private readonly IHttpClientFactory _HttpClientFactory;

	public ZernioAggregatorAdapter(IHttpClientFactory httpClientFactory) {
		this._HttpClientFactory = httpClientFactory;
	}

	public AggregatorKind Kind {
		get { return AggregatorKind.Zernio; }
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

	/// <summary>Malformed input is a typed failure, never an empty import list.</summary>
	internal static ListedAccounts ParseAccounts(string body) {
		try {
			using var document = JsonDocument.Parse(body);
			if (document.RootElement.ValueKind != JsonValueKind.Object
				|| !document.RootElement.TryGetProperty("accounts", out var accounts)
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
						?? ZernioAggregatorAdapter._String(account, "avatar")
				));
			}

			return new ListedAccounts.Success(listed);
		} catch (JsonException) {
			return ZernioAggregatorAdapter._MalformedAccounts();
		}
	}

	private static string? _String(JsonElement element, string property) {
		return element.TryGetProperty(property, out var value)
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
