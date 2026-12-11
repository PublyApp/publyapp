using System.Globalization;
using System.Text.RegularExpressions;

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
}

/// <summary>
/// The numbers a failure sentence needs (#2653): the failing thread segment (1-based) and the
/// thread length, and the missing image (1-based). All null when the sentence has none.
/// </summary>
public readonly record struct PublicationFailureDetail(int? Segment = null, int? SegmentTotal = null, int? Image = null);

/// <summary>A row's stored cause read as a stable reason code plus provider-written text.</summary>
public readonly record struct PublicationFailureCause(
	PublicationFailureReason? Reason,
	string? Cause,
	PublicationFailureDetail Detail = default
);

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
			PublicationFailureReason.OperatorDisabled => "operator_disabled",
			PublicationFailureReason.PostUnpublishable => "post_unpublishable",
			PublicationFailureReason.ContentRefused => "content_refused",
			PublicationFailureReason.MediaMissing => "media_missing",
			PublicationFailureReason.LeftAggregator => "left_aggregator",
			PublicationFailureReason.CannotConfirm => "cannot_confirm",
			PublicationFailureReason.ProviderNotSupported => "provider_not_supported",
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
		("the post can no longer be published: ", PublicationFailureReason.PostUnpublishable, true),
		(
			"the page left the aggregator after an unconfirmed post; check the page",
			PublicationFailureReason.LeftAggregator,
			false
		),
		("cannot confirm the earlier write", PublicationFailureReason.CannotConfirm, false),
	];

	// Legacy sentences with a variable part: the provider label ("Bluesky refused the content: X",
	// "Bluesky publishing is disabled by the operator; ...") or the image position. The named
	// groups give the provider text ("cause") and the numbers.
	private static readonly (Regex Pattern, PublicationFailureReason Reason)[] _LegacyReasonPatterns = [
		(
			new Regex(
				@"^[A-Za-z ]+ publishing is disabled by the operator; retry once it is enabled again$",
				RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)
			),
			PublicationFailureReason.OperatorDisabled
		),
		(
			new Regex(
				@"^[A-Za-z ]+ refused the content: (?<cause>.*)$",
				RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Singleline,
				TimeSpan.FromMilliseconds(100)
			),
			PublicationFailureReason.ContentRefused
		),
		(
			new Regex(
				@"^image (?<image>\d+)(?: of segment (?<segment>\d+))? is no longer available$",
				RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)
			),
			PublicationFailureReason.MediaMissing
		),
	];

	// "Published 2 of 5 segments; segment 3 failed: " stacked in front of a thread's cause.
	private static readonly Regex _LegacyProgressPrefix = new(
		@"^Published \d+ of (?<total>\d+) segments; segment (?<segment>\d+) failed: ",
		RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)
	);

	private const string _LegacyReviewSuffix = ". Check the role, then mark it published or retry";

	/// <summary>
	/// The reason, detail and provider-written cause of a Failed/Paused row: the stored
	/// reason when there is one, else the known legacy English sentence recognised by prefix
	/// or pattern (one place, #2653). The cause never carries an API-authored sentence.
	/// </summary>
	public static PublicationFailureCause Resolve(
		string? storedCause, PublicationFailureReason? storedReason, PublicationFailureDetail storedDetail = default
	) {
		if (storedReason is not null) {
			// A row written before the detail columns may still carry the progress prefix.
			var (remainder, detail) = PublicationFailureCategoryWire._SplitProgress(
				LastErrorSanitiser.Sanitize(storedCause)?.Trim(), storedDetail
			);
			// #2671 parked rows with AlreadyMaybePublished and these English sentences as the cause.
			if (storedReason is PublicationFailureReason.AlreadyMaybePublished
				&& PublicationFailureCategoryWire._RecogniseLegacy(remainder) is {
					Reason: PublicationFailureReason.LeftAggregator or PublicationFailureReason.CannotConfirm,
				} parked) {
				return parked with { Detail = detail };
			}

			return new PublicationFailureCause(
				storedReason, PublicationFailureCategoryWire.CauseOrNull(remainder), detail
			);
		}

		var sanitised = LastErrorSanitiser.Sanitize(storedCause)?.Trim();
		var (rest, progressDetail) = PublicationFailureCategoryWire._SplitProgress(sanitised, storedDetail);
		if (PublicationFailureCategoryWire._RecogniseLegacy(rest) is { } legacy) {
			return legacy with {
				Detail = new PublicationFailureDetail(
					legacy.Detail.Segment ?? progressDetail.Segment,
					legacy.Detail.SegmentTotal ?? progressDetail.SegmentTotal,
					legacy.Detail.Image
				),
			};
		}

		return new PublicationFailureCause(null, PublicationFailureCategoryWire.CauseOrNull(rest), progressDetail);
	}

	// The text after the stacked progress prefix of an old thread failure, with the prefix read
	// as a detail; the text unchanged and the stored detail when there is no prefix.
	private static (string? Remainder, PublicationFailureDetail Detail) _SplitProgress(
		string? sanitised, PublicationFailureDetail storedDetail
	) {
		var match = sanitised is null ? null : PublicationFailureCategoryWire._LegacyProgressPrefix.Match(sanitised);
		if (sanitised is null || match is not { Success: true }) {
			return (sanitised, storedDetail);
		}

		return (
			sanitised[match.Length..],
			new PublicationFailureDetail(
				PublicationFailureCategoryWire._GroupNumber(match, "segment"),
				PublicationFailureCategoryWire._GroupNumber(match, "total")
			)
		);
	}

	private static PublicationFailureCause? _RecogniseLegacy(string? sanitised) {
		if (sanitised is null) {
			return null;
		}

		foreach (var (prefix, reason, hasCause) in PublicationFailureCategoryWire._LegacyReasonPrefixes) {
			if (sanitised.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) {
				var inner = hasCause
					? PublicationFailureCategoryWire._LegacyCause(sanitised, prefix)
					: default;
				return new PublicationFailureCause(reason, inner.Cause, inner.Detail);
			}
		}

		foreach (var (pattern, reason) in PublicationFailureCategoryWire._LegacyReasonPatterns) {
			var match = pattern.Match(sanitised);
			if (match.Success) {
				return new PublicationFailureCause(
					reason,
					PublicationFailureCategoryWire.CauseOrNull(match.Groups["cause"].Value),
					new PublicationFailureDetail(
						PublicationFailureCategoryWire._GroupNumber(match, "segment"),
						null,
						PublicationFailureCategoryWire._GroupNumber(match, "image")
					)
				);
			}
		}

		return null;
	}

	private static int? _GroupNumber(Match match, string group) {
		return match.Groups[group].Success
			? int.Parse(match.Groups[group].Value, CultureInfo.InvariantCulture)
			: null;
	}

	/// <summary>The reason, detail and cause shown for a row: only Failed/Paused rows carry any.</summary>
	public static PublicationFailureCause ResolveForStatus(
		PublicationStatus status,
		string? storedCause,
		PublicationFailureReason? storedReason,
		PublicationFailureDetail storedDetail = default
	) {
		return status is PublicationStatus.Failed or PublicationStatus.Paused
			? PublicationFailureCategoryWire.Resolve(storedCause, storedReason, storedDetail)
			: new PublicationFailureCause(null, null);
	}

	// "publishing did not succeed after 5 attempts: X" keeps its text after "attempts: ".
	private static PublicationFailureCause _LegacyCause(string sanitised, string prefix) {
		var rest = sanitised[prefix.Length..];
		var attemptsMarker = rest.IndexOf("attempts: ", StringComparison.Ordinal);
		if (prefix.StartsWith("publishing", StringComparison.Ordinal)) {
			rest = attemptsMarker < 0 ? string.Empty : rest[(attemptsMarker + "attempts: ".Length)..];
		}

		if (rest.EndsWith(PublicationFailureCategoryWire._LegacyReviewSuffix, StringComparison.Ordinal)) {
			rest = rest[..^PublicationFailureCategoryWire._LegacyReviewSuffix.Length];
		}

		// An exhausted run parked for review nests one legacy sentence (or the progress
		// prefix) in the other: keep only the provider text at the bottom, and its numbers.
		var inner = PublicationFailureCategoryWire.Resolve(rest, null);
		return new PublicationFailureCause(null, inner.Cause, inner.Detail);
	}

	public static string Format(PublicationFailureCategory category) {
		return category switch {
			PublicationFailureCategory.Reconnect => "reconnect",
			PublicationFailureCategory.FixContent => "fix_content",
			PublicationFailureCategory.RetryLater => "retry_later",
			PublicationFailureCategory.Unknown => "unknown",
			PublicationFailureCategory.NeedsReview => "needs_review",
			PublicationFailureCategory.Unsupported => "unsupported",
			_ => throw new ArgumentOutOfRangeException(
				nameof(category), category, "Unhandled PublicationFailureCategory"
			),
		};
	}

	/// <summary>
	/// The category a Failed/Paused row is shown under, as its wire value; null on every
	/// other status. Rows that failed before categories existed read as Reconnect
	/// (Paused) or Unknown (Failed) (#647), unless their legacy cause is recognised as a
	/// reason whose category is known: the category then follows the reason, so the badge
	/// and the actions agree with the sentence. One rule for every publication list.
	/// </summary>
	public static string? FormatForStatus(
		PublicationStatus status, PublicationFailureCategory? stored, PublicationFailureReason? reason = null
	) {
		if (status is not (PublicationStatus.Failed or PublicationStatus.Paused)) {
			return null;
		}

		var category = stored is null or PublicationFailureCategory.Unknown
			? PublicationFailureCategoryWire._CategoryOf(reason) ?? stored
			: stored;
		return PublicationFailureCategoryWire.Format(
			category ?? (status == PublicationStatus.Paused
				? PublicationFailureCategory.Reconnect
				: PublicationFailureCategory.Unknown)
		);
	}

	// The category each reason is written with by the job handler and the account handlers.
	// The review reasons have none: a needs-review row is only ever stored as such, so a
	// legacy row is never offered the mark-as-published action.
	private static PublicationFailureCategory? _CategoryOf(PublicationFailureReason? reason) {
		return reason switch {
			PublicationFailureReason.AccountDisconnected
				or PublicationFailureReason.AccountNeedsReconnect => PublicationFailureCategory.Reconnect,
			PublicationFailureReason.PostDeleted
				or PublicationFailureReason.PostUnpublishable
				or PublicationFailureReason.ContentRefused
				or PublicationFailureReason.MediaMissing => PublicationFailureCategory.FixContent,
			PublicationFailureReason.ProviderNotSupported => PublicationFailureCategory.Unsupported,
			PublicationFailureReason.MissedWhilePaused
				or PublicationFailureReason.AttemptsExhausted
				or PublicationFailureReason.OperatorDisabled => PublicationFailureCategory.RetryLater,
			PublicationFailureReason.AlreadyMaybePublished
				or PublicationFailureReason.LeftAggregator
				or PublicationFailureReason.CannotConfirm
				or null => null,
			_ => null,
		};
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
