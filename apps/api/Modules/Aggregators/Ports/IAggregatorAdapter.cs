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
/// What the aggregator itself says about an account. A state it does not report is
/// <see cref="Usable"/>: we never block a page on a guess.
/// </summary>
public enum AggregatorAccountHealth {
	Usable,
	/// <summary>Its link to the platform is dead; the owner reconnects it at the aggregator.</summary>
	NeedsReconnection,
	/// <summary>The link works but the aggregator will not post to it (not enabled for posting).</summary>
	CannotPost,
}

public static class AggregatorAccountHealthWire {
	public static string Format(AggregatorAccountHealth health) {
		return health switch {
			AggregatorAccountHealth.Usable => "usable",
			AggregatorAccountHealth.NeedsReconnection => "needs_reconnection",
			AggregatorAccountHealth.CannotPost => "cannot_post",
			_ => throw new ArgumentOutOfRangeException(nameof(health), health, "Unhandled AggregatorAccountHealth"),
		};
	}

}

/// <summary>One platform account the aggregator lists for a key.</summary>
public sealed record ListedAccount(
	string AggregatorAccountId,
	string Platform,
	string Handle,
	string? AvatarUrl,
	AggregatorAccountHealth Health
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

/// <summary>Why an aggregator will not send us results. Stored numerically; the front owns the sentence.</summary>
public enum AggregatorWebhookFailure {
	KeyRefused = 1,
	/// <summary>The key works but may not manage webhooks.</summary>
	NotAllowed = 2,
	PlanBlocked = 3,
	/// <summary>The aggregator refused the webhook itself, for example past its maximum number.</summary>
	Refused = 4,
	Unreachable = 5,
	/// <summary>This installation has no public https address to report to.</summary>
	NoPublicAddress = 6,
}

public static class AggregatorWebhookFailureWire {
	public static string Format(AggregatorWebhookFailure failure) {
		return failure switch {
			AggregatorWebhookFailure.KeyRefused => "key_refused",
			AggregatorWebhookFailure.NotAllowed => "not_allowed",
			AggregatorWebhookFailure.PlanBlocked => "plan_blocked",
			AggregatorWebhookFailure.Refused => "refused",
			AggregatorWebhookFailure.Unreachable => "unreachable",
			AggregatorWebhookFailure.NoPublicAddress => "no_public_address",
			_ => throw new ArgumentOutOfRangeException(nameof(failure), failure, "Unhandled AggregatorWebhookFailure"),
		};
	}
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

/// <summary>Where one post stands at the aggregator.</summary>
public abstract record AggregatorPostResult {
	public sealed record Published(string PostId, string PlatformPostId, string PlatformUrl)
		: AggregatorPostResult;

	/// <summary>The aggregator took the post and still works on it; <paramref name="Cause"/> says so in plain words.</summary>
	public sealed record Pending(string PostId, string Cause) : AggregatorPostResult;

	/// <summary><paramref name="Cause"/> never contains the key.</summary>
	/// <param name="SpendsKey">See <see cref="Publishing.Providers.PublishResult.SpendsKey"/>.</param>
	public sealed record Failed(
		AggregatorErrorCategory Category,
		string Cause,
		TimeSpan? RetryAfter = null,
		bool SpendsKey = false
	) : AggregatorPostResult;
}

/// <summary>The one webhook the aggregator should hold for <paramref name="Url"/>.</summary>
public sealed record AggregatorWebhookCall(string ApiKey, string Url, string Secret) {
	// A positional record would print both secrets from any log or assertion.
	public override string ToString() {
		return $"{nameof(AggregatorWebhookCall)} {{ ApiKey = [REDACTED], Secret = [REDACTED], "
			+ $"Url = {this.Url} }}";
	}
}

public abstract record WebhookRegistration {
	public sealed record Registered(string WebhookId) : WebhookRegistration;

	public sealed record Refused(AggregatorWebhookFailure Failure) : WebhookRegistration;
}

/// <summary>
/// One delivery about a post: the aggregator's own id, the publication id we sent along with
/// the post, and where the post stands now. <paramref name="SentKey"/> is the idempotency key it
/// was sent under; null when the post does not say.
/// </summary>
public sealed record AggregatorEvent(
	string PostId,
	Guid? PublicationId,
	AggregatorPostResult Result,
	string? SentKey = null
);

/// <summary>The one port to an aggregator.</summary>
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

	/// <summary>
	/// Reads one post by the aggregator's own id. An answer that is not the post itself says
	/// nothing about it, so it is a <see cref="AggregatorErrorCategory.WriteMayHaveLanded"/>.
	/// </summary>
	Task<AggregatorPostResult> GetPostAsync(
		string apiKey,
		string postId,
		CancellationToken cancellationToken
	);

	/// <summary>
	/// Asks the aggregator to report post results to us. It looks the webhook up by its address
	/// first, so repeating the call never leaves two of them.
	/// </summary>
	Task<WebhookRegistration> RegisterWebhookAsync(
		AggregatorWebhookCall call,
		CancellationToken cancellationToken
	);

	/// <summary>Deletes the webhook; null when it is gone, else why the aggregator kept it.</summary>
	Task<AggregatorWebhookFailure?> UnregisterWebhookAsync(
		string apiKey,
		string webhookId,
		CancellationToken cancellationToken
	);

	/// <summary>Whether the raw bytes were signed with this secret; compared in constant time.</summary>
	bool VerifyWebhook(ReadOnlySpan<byte> rawBody, IHeaderDictionary headers, string secret);

	/// <summary>Reads a verified delivery; null when it says nothing final about a post.</summary>
	AggregatorEvent? ParseWebhook(ReadOnlySpan<byte> rawBody);
}
