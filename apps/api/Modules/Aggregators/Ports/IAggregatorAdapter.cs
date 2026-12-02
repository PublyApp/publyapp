namespace PublyApp.Api.Modules.Aggregators.Ports;

/// <summary>What the generic Integrations UI shows about an aggregator: the ONLY source of its words.</summary>
public sealed record AggregatorMetadata(
	string DisplayName,
	string KeyHelpUrl,
	IReadOnlyList<string> SupportedPlatforms
);

public abstract record KeyCheck {
	public sealed record Valid() : KeyCheck;

	/// <summary>The aggregator refused the key. <paramref name="Cause"/> never contains it.</summary>
	public sealed record Rejected(string Cause) : KeyCheck;

	/// <summary>Transport, timeout, 429 or 5xx: nothing is known about the key.</summary>
	public sealed record Unreachable(string Cause) : KeyCheck;
}

/// <summary>One platform account the aggregator lists for a key.</summary>
public sealed record ListedAccount(
	string AggregatorAccountId,
	string Platform,
	string Handle,
	string? AvatarUrl
);

/// <summary>
/// The aggregator's account list, classified like a key check so the caller can answer
/// a refused key differently from an unreachable API.
/// </summary>
public abstract record ListedAccounts {
	public sealed record Success(IReadOnlyList<ListedAccount> Accounts) : ListedAccounts;

	/// <summary>The aggregator refused the key. <paramref name="Cause"/> never contains it.</summary>
	public sealed record Rejected(string Cause) : ListedAccounts;

	/// <summary>Transport, timeout, 429 or 5xx: the list is unknown.</summary>
	public sealed record Unreachable(string Cause) : ListedAccounts;

	/// <summary>The aggregator answered, but not with an account list this port understands.</summary>
	public sealed record Malformed(string Cause) : ListedAccounts;
}

/// <summary>The one port to an aggregator; publishing and webhooks join it in their slice.</summary>
public interface IAggregatorAdapter {
	AggregatorKind Kind { get; }

	AggregatorMetadata Describe();

	Task<KeyCheck> CheckKeyAsync(string apiKey, CancellationToken cancellationToken);

	Task<ListedAccounts> ListAccountsAsync(string apiKey, CancellationToken cancellationToken);
}
