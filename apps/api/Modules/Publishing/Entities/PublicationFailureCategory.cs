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

public static class PublicationFailureCategoryWire {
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
