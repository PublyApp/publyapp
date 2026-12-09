using System.Globalization;

using PublyApp.Api.Modules.SocialAccounts.Lib;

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
	/// provider role, then marks the post published or retries.
	/// </summary>
	NeedsReview = 5,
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
}

/// <summary>A row's stored cause read as a stable reason code plus provider-written text.</summary>
public readonly record struct PublicationFailureCause(PublicationFailureReason? Reason, string? Cause);

public static class PublicationFailureCategoryWire {
	public static string? FormatReason(PublicationFailureReason? reason) {
		return reason switch {
			null => null,
			PublicationFailureReason.PostDeleted => "post_deleted",
			PublicationFailureReason.AccountDisconnected => "account_disconnected",
			PublicationFailureReason.MissedWhilePaused => "missed_while_paused",
			PublicationFailureReason.AlreadyMaybePublished => "already_maybe_published",
			PublicationFailureReason.AttemptsExhausted => "attempts_exhausted",
			PublicationFailureReason.AccountNeedsReconnect => "account_needs_reconnect",
			_ => throw new ArgumentOutOfRangeException(
				nameof(reason), reason, "Unhandled PublicationFailureReason"
			),
		};
	}

	// English sentences older versions stored as the cause (prefix, reason, whether the
	// provider text follows it). Rows holding one read as the reason code plus the
	// provider text; no data is rewritten (#2653).
	private static readonly (string Prefix, PublicationFailureReason Reason, bool HasCause)[] _LegacyReasonPrefixes = [
		("the post behind this publication no longer exists", PublicationFailureReason.PostDeleted, false),
		("its social account was disconnected", PublicationFailureReason.AccountDisconnected, false),
		(
			"it was not published at its scheduled time because the account needed reconnection",
			PublicationFailureReason.MissedWhilePaused,
			false
		),
		(
			"it may already be on the provider, so it was not sent again: ",
			PublicationFailureReason.AlreadyMaybePublished,
			true
		),
		("publishing did not succeed after ", PublicationFailureReason.AttemptsExhausted, true),
		("the social account needs reconnecting: ", PublicationFailureReason.AccountNeedsReconnect, true),
	];

	private const string _LegacyReviewSuffix = ". Check the role, then mark it published or retry";

	/// <summary>
	/// The reason and provider-written cause of a Failed/Paused row: the stored reason
	/// when there is one, else the known legacy English sentence recognised by prefix
	/// (one place, #2653). The cause never carries an API-authored sentence.
	/// </summary>
	public static PublicationFailureCause Resolve(string? storedCause, PublicationFailureReason? storedReason) {
		if (storedReason is not null) {
			return new PublicationFailureCause(storedReason, PublicationFailureCategoryWire.CauseOrNull(storedCause));
		}

		var sanitised = LastErrorSanitiser.Sanitize(storedCause)?.Trim();
		foreach (var (prefix, reason, hasCause) in PublicationFailureCategoryWire._LegacyReasonPrefixes) {
			if (sanitised is not null && sanitised.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) {
				return new PublicationFailureCause(
					reason,
					hasCause ? PublicationFailureCategoryWire._LegacyCause(sanitised, prefix) : null
				);
			}
		}

		return new PublicationFailureCause(null, PublicationFailureCategoryWire.CauseOrNull(storedCause));
	}

	/// <summary>The reason and cause shown for a row: only Failed/Paused rows carry either.</summary>
	public static PublicationFailureCause ResolveForStatus(
		PublicationStatus status, string? storedCause, PublicationFailureReason? storedReason
	) {
		return status is PublicationStatus.Failed or PublicationStatus.Paused
			? PublicationFailureCategoryWire.Resolve(storedCause, storedReason)
			: new PublicationFailureCause(null, null);
	}

	// "publishing did not succeed after 5 attempts: X" keeps its text after "attempts: ".
	private static string? _LegacyCause(string sanitised, string prefix) {
		var rest = sanitised[prefix.Length..];
		var attemptsMarker = rest.IndexOf("attempts: ", StringComparison.Ordinal);
		if (prefix.StartsWith("publishing", StringComparison.Ordinal)) {
			rest = attemptsMarker < 0 ? string.Empty : rest[(attemptsMarker + "attempts: ".Length)..];
		}

		if (rest.EndsWith(PublicationFailureCategoryWire._LegacyReviewSuffix, StringComparison.Ordinal)) {
			rest = rest[..^PublicationFailureCategoryWire._LegacyReviewSuffix.Length];
		}

		// An exhausted run parked for review nests one legacy sentence in the other: keep
		// only the provider text at the bottom.
		var inner = PublicationFailureCategoryWire.Resolve(rest, null);
		return inner.Reason is null ? PublicationFailureCategoryWire.CauseOrNull(rest) : inner.Cause;
	}

	public static string Format(PublicationFailureCategory category) {
		return category switch {
			PublicationFailureCategory.Reconnect => "reconnect",
			PublicationFailureCategory.FixContent => "fix_content",
			PublicationFailureCategory.RetryLater => "retry_later",
			PublicationFailureCategory.Unknown => "unknown",
			PublicationFailureCategory.NeedsReview => "needs_review",
			_ => throw new ArgumentOutOfRangeException(
				nameof(category), category, "Unhandled PublicationFailureCategory"
			),
		};
	}

	/// <summary>
	/// The category a Failed/Paused row is shown under, as its wire value; null on every
	/// other status. Rows that failed before categories existed read as Reconnect
	/// (Paused) or Unknown (Failed) (#647). One rule for every publication list.
	/// </summary>
	public static string? FormatForStatus(PublicationStatus status, PublicationFailureCategory? stored) {
		if (status is not (PublicationStatus.Failed or PublicationStatus.Paused)) {
			return null;
		}

		return PublicationFailureCategoryWire.Format(
			stored ?? (status == PublicationStatus.Paused
				? PublicationFailureCategory.Reconnect
				: PublicationFailureCategory.Unknown)
		);
	}

	// English sentences older versions stored as the cause when a provider supplied
	// nothing visible (#2013). They are never sent or stored any more: the client
	// translates the category instead (#2653). Rows that still hold one read as no cause.
	private static readonly string[] _LegacyDefaultCauses = [
		"the social account needs reconnecting",
		"the provider refused the post content",
		"the provider could not be reached; try again later",
		"the outcome could not be classified",
		"it may already be on the provider; check the role, then mark it published or retry",
	];

	/// <summary>
	/// The sanitised provider-written cause, or null when nothing visible survives
	/// (empty, whitespace, control or invisible characters only), or when it is one of
	/// the legacy default sentences. The client shows the translated category message
	/// for a null cause (#2653).
	/// </summary>
	public static string? CauseOrNull(string? cause) {
		var sanitised = LastErrorSanitiser.Sanitize(cause);
		if (sanitised is null || !PublicationFailureCategoryWire._HasVisibleText(sanitised)) {
			return null;
		}

		return PublicationFailureCategoryWire._LegacyDefaultCauses.Contains(
			sanitised.Trim(), StringComparer.OrdinalIgnoreCase
		) ? null : sanitised;
	}

	private static bool _HasVisibleText(string? text) {
		return text is not null && text.Any(character =>
			!char.IsWhiteSpace(character)
			&& !char.IsControl(character)
			&& character != '\u2800'
			&& char.GetUnicodeCategory(character) is not (
				UnicodeCategory.Format or UnicodeCategory.OtherNotAssigned
			));
	}
}
