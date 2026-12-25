namespace PublyApp.Api.Modules.Publishing.Providers;

/// <summary>
/// Classified outcome of one provider delivery attempt (Epic D §3): the caller maps
/// each kind onto exactly one domain status — success kinds land Published, account
/// failures pause the publication and flag the account NeedsReconnect, content
/// failures fail without retry, transient failures go back to the jobs engine.
/// Causes are human-readable, sanitised, and never carry secrets.
/// </summary>
public abstract record PublishResult {
	/// <summary>
	/// True only when the provider holds the post and will not try it again, so the same key would
	/// replay its failure. Either its only try was refused by the platform, or the result is
	/// <see cref="Ambiguous"/>: then nothing is sent before a member says the post is not online.
	/// </summary>
	public bool SpendsKey { get; init; }

	/// <summary>A fresh record was created.</summary>
	/// <param name="AggregatorPostId">The aggregator's own post id (aggregated route only).</param>
	public sealed record Published(string RecordId, string RecordUrl, string? AggregatorPostId = null)
		: PublishResult;

	/// <summary>
	/// The deterministic record key collided with an EXISTING record (a previous
	/// attempt created it, then timed out). Treated as SUCCESS carrying THAT record's
	/// identity — never a duplicate.
	/// </summary>
	public sealed record AlreadyExistsTreatedAsPublished(string RecordId, string RecordUrl)
		: PublishResult;

	/// <summary>
	/// The aggregator took the post and still works on it: neither published nor failed.
	/// <paramref name="Cause"/> is what the user reads if no final answer ever comes.
	/// </summary>
	public sealed record Pending(string AggregatorPostId, string Cause) : PublishResult;

	/// <summary>The credential/session was refused: reconnect the account.</summary>
	public sealed record AccountFailure(string Cause) : PublishResult;

	/// <summary>
	/// No publisher serves the account's network on its route (e.g. Facebook without an
	/// aggregator): refused at lookup. The account is fine, so it is never flagged.
	/// </summary>
	public sealed record NotSupported(string Cause) : PublishResult;

	/// <summary>
	/// The ORGANISATION's connection is refused or blocked (key, plan).
	/// <paramref name="ProtectedKey"/> is the key version the refused call used, so a
	/// rotation that landed in flight is not flagged.
	/// </summary>
	public sealed record ConnectionFailure(string Cause, bool InvalidateKey = false, string? ProtectedKey = null)
		: PublishResult;

	/// <summary>
	/// The content itself was refused (e.g. too long): retrying cannot help.
	/// <paramref name="StatusExists"/> marks a failure found AFTER a status was confirmed live
	/// (a deduped resend that does not match): the journal must keep that status in mind.
	/// </summary>
	public sealed record ContentFailure(string Cause, bool StatusExists = false) : PublishResult;

	/// <summary>
	/// The write may or may not have been applied (timeout, connection reset, 5xx,
	/// unreadable answer AFTER the request could have been accepted, #2176): never
	/// blindly re-sent — the next attempt reconciles first.
	/// </summary>
	public sealed record Ambiguous(string Cause, TimeSpan? RetryAfter = null) : PublishResult;

	/// <summary>
	/// Server or transport trouble where the write was provably NOT applied (429,
	/// connection refused, upload phase): retry later with backoff.
	/// </summary>
	public sealed record TransientFailure(string Cause, TimeSpan? RetryAfter = null) : PublishResult;
}

/// <summary>Names the follow-up a provider failure is about, so a thread's cause says which segment (#2181).</summary>
public static class PublishResultSegments {
	public static PublishResult Name(PublishResult failure, int position) {
		if (position == 0) {
			return failure;
		}

		var prefix = $"segment {position + 1}: ";
		return failure switch {
			PublishResult.ContentFailure content => content with { Cause = prefix + content.Cause },
			PublishResult.TransientFailure transient => transient with { Cause = prefix + transient.Cause },
			PublishResult.AccountFailure account => account with { Cause = prefix + account.Cause },
			_ => failure,
		};
	}
}
