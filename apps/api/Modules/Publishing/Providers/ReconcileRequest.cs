using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Providers;

public sealed record ReconcileRequest {
	public required Guid PublicationId { get; init; }
	public required string IdempotencyKey { get; init; }
	public required int SegmentPosition { get; init; }
	public required SocialSession Session { get; init; }
	public SocialProvider Provider { get; init; } = SocialProvider.Bluesky;

	/// <summary>When this segment was FIRST sent (a dedupe window runs from there).</summary>
	public required DateTime FirstAttemptAtUtc { get; init; }

	/// <summary>
	/// The text this segment would now publish (#2181): a record that exists with other
	/// text was sent before an edit, so it is NOT this segment's success. Null = not checked.
	/// </summary>
	public string? ExpectedText { get; init; }

	/// <summary>
	/// True when a resend would go out under a NEW idempotency key (a re-issued publication
	/// after a failed one, #2181): a provider that only dedupes by key cannot vouch for it.
	/// </summary>
	public bool ResendUnderNewKey { get; init; }
}

/// <summary>Outcome of reconciling one ambiguous write.</summary>
public abstract record ReconcileResult {
	/// <summary>The record exists: record it as published and continue after it.</summary>
	public sealed record Found(CompletedSegment Segment) : ReconcileResult;

	/// <summary>Confirmed absent, or a resend is deduplicated by the provider: write again.</summary>
	public sealed record SafeToResend : ReconcileResult;

	/// <summary>Existence cannot be ruled out: ask the user, never resend.</summary>
	public sealed record NeedsReview(string Cause) : ReconcileResult;

	/// <summary>The lookup itself failed: back off and look again.</summary>
	public sealed record Unavailable(string Cause) : ReconcileResult;
}
