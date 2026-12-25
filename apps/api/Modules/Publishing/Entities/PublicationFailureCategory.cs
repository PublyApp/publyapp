namespace PublyApp.Api.Modules.Publishing.Entities;

/// <summary>
/// What the user can do about a Failed or Paused publication (#647): exactly one
/// category, so the UI shows exactly one primary action. Stored as a number
/// (pinned by CK_Publication_FailureCategory); null on every non-failure status
/// and on rows that failed before categories existed (shown as Unknown).
/// </summary>
public enum PublicationFailureCategory {
	/// <summary>Credentials rejected: reconnect the account.</summary>
	Reconnect = 1,
	/// <summary>The provider refused the content: edit the post.</summary>
	FixContent = 2,
	/// <summary>Network / 5xx / rate limit, retries exhausted: retry now.</summary>
	RetryLater = 3,
	/// <summary>The outcome could not be classified: retry now.</summary>
	Unknown = 4,
	/// <summary>
	/// An ambiguous write could not be ruled in or out (#2176): the user checks the
	/// provider profile, then marks the post published or retries.
	/// </summary>
	NeedsReview = 5,
	/// <summary>
	/// The network has no integration on the account's route (#2739): retrying cannot help,
	/// so the UI offers no retry. The account itself is fine.
	/// </summary>
	Unsupported = 6,
}

/// <summary>
/// Why a Failed/Paused publication stopped, where a plain sentence carries meaning
/// beyond its category (#2653). The API stores and sends this stable code; the front
/// owns the sentence (EN and FR). Stored as a number (CK_Publication_FailureReason).
/// </summary>
public enum PublicationFailureReason {
	/// <summary>The post behind the publication was deleted.</summary>
	PostDeleted = 1,
	/// <summary>The user disconnected the social account.</summary>
	AccountDisconnected = 2,
	/// <summary>It was due while the account needed reconnecting, so it never went out.</summary>
	MissedWhilePaused = 3,
	/// <summary>An ambiguous write: it may already be on the provider, so it was not sent again.</summary>
	AlreadyMaybePublished = 4,
	/// <summary>Automatic retries ran out.</summary>
	AttemptsExhausted = 5,
	/// <summary>The provider rejected the account's credentials.</summary>
	AccountNeedsReconnect = 6,
	/// <summary>The operator switched the provider off: a plain retry works once it is back.</summary>
	OperatorDisabled = 7,
	/// <summary>The post no longer fits the provider; the cause carries what no longer fits.</summary>
	PostUnpublishable = 8,
	/// <summary>The provider refused the content; the cause is the provider's own text.</summary>
	ContentRefused = 9,
	/// <summary>An image of the post is gone from storage; the detail names which one.</summary>
	MediaMissing = 10,
	/// <summary>The page left the aggregator after an unconfirmed post.</summary>
	LeftAggregator = 11,
	/// <summary>The earlier write could not be confirmed, so nothing was sent again.</summary>
	CannotConfirm = 12,
	/// <summary>The network has no integration on the account's route; the account itself is fine.</summary>
	ProviderNotSupported = 13,
	/// <summary>The organisation was suspended or deleted when it came due: nothing was sent (#1488).</summary>
	OrganisationUnusable = 14,
}
