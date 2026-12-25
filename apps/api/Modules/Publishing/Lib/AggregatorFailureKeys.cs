namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// Stable keys stored as the cause of a post an aggregator reports as failed without giving a
/// message. The client words them (EN and FR); the API never stores or sends the sentence.
/// </summary>
public static class AggregatorFailureKeys {
	public const string AccountMustReconnect = "aggregator_failure.account_must_reconnect";
	public const string ContentRefused = "aggregator_failure.content_refused";
	public const string QuotaExhausted = "aggregator_failure.quota_exhausted";
	public const string RateLimit = "aggregator_failure.rate_limit";
	public const string Spam = "aggregator_failure.spam";
	public const string PlatformError = "aggregator_failure.platform_error";
	public const string SystemError = "aggregator_failure.system_error";
	public const string NoReason = "aggregator_failure.no_reason";

	// The English sentences rows stored before the keys existed; read as the key, nothing is rewritten.
	private const string _LegacyPrefix = "Zernio could not publish the post: ";

	private static readonly (string Why, string Key)[] _Legacy = [
		("the account must be reconnected there", AggregatorFailureKeys.AccountMustReconnect),
		("the network refused the content", AggregatorFailureKeys.ContentRefused),
		("the network's posting quota is used up", AggregatorFailureKeys.QuotaExhausted),
		("the network limits how often this account can post", AggregatorFailureKeys.RateLimit),
		("the network blocked it as spam", AggregatorFailureKeys.Spam),
		("the network had an error", AggregatorFailureKeys.PlatformError),
		("Zernio had an error", AggregatorFailureKeys.SystemError),
		("it gave no reason", AggregatorFailureKeys.NoReason),
	];

	/// <summary>The key a stored legacy sentence stands for; null for any other text.</summary>
	public static string? FromLegacy(string? cause) {
		if (cause is null || !cause.StartsWith(AggregatorFailureKeys._LegacyPrefix, StringComparison.Ordinal)) {
			return null;
		}

		var why = cause[AggregatorFailureKeys._LegacyPrefix.Length..];
		foreach (var (legacyWhy, key) in AggregatorFailureKeys._Legacy) {
			if (why == legacyWhy) {
				return key;
			}
		}

		return null;
	}
}
