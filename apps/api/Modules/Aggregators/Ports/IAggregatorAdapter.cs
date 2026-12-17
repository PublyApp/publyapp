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

/// <summary>
/// One platform account the aggregator lists for a key. <paramref name="NeedsReconnection"/>
/// is true only when the aggregator itself says its link to the platform is dead; a state
/// the aggregator does not report is false (the account is treated as usable).
/// </summary>
public sealed record ListedAccount(
	string AggregatorAccountId,
	string Platform,
	string Handle,
	string? AvatarUrl,
	bool NeedsReconnection = false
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

/// <summary>What went wrong with a publish, in aggregator-neutral words.</summary>
public enum AggregatorErrorCategory {
	KeyRejected,
	PlanLimit,
	AccountProblem,
	ContentRejected,
	DuplicateContent,
	Transient,
	ReplayDiffers,
	WriteMayHaveLanded,
}

/// <summary>
/// What the generic publisher must know about an aggregator's own rules. A null
/// <paramref name="IdempotencyWindow"/> means no idempotency: never auto-resend.
/// </summary>
public sealed record AggregatorTraits(TimeSpan? IdempotencyWindow);

/// <summary>One post to send through an aggregator: text only until the media path ships.</summary>
public sealed record AggregatorPublishCall(
	string ApiKey,
	Guid PublicationId,
	string AggregatorAccountId,
	string Platform,
	string Content,
	string IdempotencyKey
) {
	// A positional record would print the organisation's key from any log or assertion.
	public override string ToString() {
		return $"{nameof(AggregatorPublishCall)} {{ ApiKey = [REDACTED], "
			+ $"PublicationId = {this.PublicationId}, "
			+ $"AggregatorAccountId = {this.AggregatorAccountId}, Platform = {this.Platform}, "
			+ $"IdempotencyKey = {this.IdempotencyKey} }}";
	}
}

/// <summary>The final answer of a publish call. A post still being processed is a failure that may have landed.</summary>
public abstract record AggregatorPostResult {
	public sealed record Published(string PostId, string PlatformPostId, string PlatformUrl)
		: AggregatorPostResult;

	/// <summary><paramref name="Cause"/> never contains the key.</summary>
	public sealed record Failed(
		AggregatorErrorCategory Category,
		string Cause,
		TimeSpan? RetryAfter = null
	) : AggregatorPostResult;
}

/// <summary>The one port to an aggregator; webhooks join it in their slice.</summary>
public interface IAggregatorAdapter {
	AggregatorKind Kind { get; }

	AggregatorTraits Traits { get; }

	AggregatorMetadata Describe();

	Task<KeyCheck> CheckKeyAsync(string apiKey, CancellationToken cancellationToken);

	Task<ListedAccounts> ListAccountsAsync(string apiKey, CancellationToken cancellationToken);

	/// <summary>
	/// Sends one post now under <see cref="AggregatorPublishCall.IdempotencyKey"/>. Classifies
	/// every outcome; never throws for an aggregator or transport answer.
	/// </summary>
	Task<AggregatorPostResult> PublishAsync(
		AggregatorPublishCall call,
		CancellationToken cancellationToken
	);
}
