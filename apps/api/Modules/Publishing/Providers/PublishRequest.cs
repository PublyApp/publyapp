using PublyApp.Api.Modules.Publishing.Providers.Capabilities;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Providers;

/// <summary>
/// Everything a publish provider needs to deliver ONE publication: ids and content
/// only, plus the ALREADY-opened session. How the credential was obtained (app
/// password, OAuth, anything Epic C grows later) is invisible here — the provider
/// consumes any <see cref="SocialSessionResult.Opened"/> outcome identically.
/// </summary>
public sealed record PublishRequest {
	public required Guid PublicationId { get; init; }

	// Deterministic (PublicationIdempotencyKey.For(publicationId)): becomes the
	// Bluesky record key suffix so a retry after a timeout collides instead of
	// duplicating (Epic A §4.1).
	public required string IdempotencyKey { get; init; }

	public required string PostBody { get; init; }

	// The exact instant the scheduler claims on; stamped as the record's createdAt.
	public required DateTime ScheduledAtUtc { get; init; }

	public required SocialSession Session { get; init; }

	// The write's route (null = native) and, if aggregated, whose key to load: the key never
	// travels in the session.
	public DeliveryRoute? DeliveryRoute { get; init; }
	public Guid? TenantId { get; init; }
	public Modules.Aggregators.Ports.AggregatorKind? AggregatorKind { get; init; }

	// The connection whose key a resend must use (the one the first write was snapshotted
	// on); null = the organisation's current connection.
	public Guid? AggregatorConnectionId { get; init; }

	// Told which connection the key was actually read from, before the first write: the job
	// snapshots THAT id, never a second read of the current one.
	public Action<Guid>? OnAggregatorConnection { get; init; }
	// Which delivery handles this request (#2174); Bluesky unless set.
	public SocialProvider Provider { get; init; } = SocialProvider.Bluesky;
	// The target account's effective limits (instance overrides applied), for a
	// provider that fits images to them; null falls back to the provider default.
	public ProviderCapability? Capability { get; init; }

	// Who sees the post (Mastodon / Pixelfed, #2186): the target account's default
	// visibility. Providers without the notion ignore it.
	public SocialPostVisibility Visibility { get; init; } = SocialPostVisibility.Public;

	// The post's images in publish order (empty for a text-only post).
	public IReadOnlyList<PublishMedia> Media { get; init; } = [];

	// The images of each follow-up segment, aligned with FollowUpSegments (#2181);
	// missing entries mean no images.
	public IReadOnlyList<IReadOnlyList<PublishMedia>> FollowUpMedia { get; init; } = [];

	/// <summary>The images of segment <paramref name="position"/> (0-based, 0 = the root).</summary>
	public IReadOnlyList<PublishMedia> MediaAt(int position) {
		if (position == 0) {
			return this.Media;
		}

		return position - 1 < this.FollowUpMedia.Count ? this.FollowUpMedia[position - 1] : [];
	}

	// Thread follow-ups (#2171): the texts of segments 2..N in order, each published
	// as a reply to the segment before it. Empty = a plain single post.
	public IReadOnlyList<string> FollowUpSegments { get; init; } = [];

	// Segments (0-based position) a previous attempt already published, with the
	// uri/cid the chain continues from. They are never published again.
	public IReadOnlyList<CompletedSegment> CompletedSegments { get; init; } = [];

	// The segment whose write follows an ambiguous earlier one under the SAME idempotency
	// key (#2181): an instance that dedupes by key answers with the ORIGINAL status, so the
	// provider confirms that status still carries the text now being sent. Null = no check.
	public int? ResendPosition { get; init; }

	// Called immediately BEFORE each externally visible write (the createRecord /
	// status POST of one segment): the job commits a journal row there (#2176).
	public Func<int, CancellationToken, Task>? OnBeforeWrite { get; init; }

	// Called right after EACH newly created (or read back) segment of a thread, so
	// progress is persisted before the next segment is attempted.
	public Func<CompletedSegment, CancellationToken, Task>? OnSegmentCompleted { get; init; }
}

/// <summary>A published thread segment: <see cref="Position"/> is 0-based (0 = root).</summary>
public sealed record CompletedSegment(int Position, string RecordId, string Cid, string RecordUrl);

/// <summary>
/// One image of the post, already read from storage by the job handler. Width and
/// height are the intrinsic pixel size of <see cref="Content"/> as stored.
/// </summary>
public sealed record PublishMedia {
	public required byte[] Content { get; init; }

	public required string ContentType { get; init; }

	public string? AltText { get; init; }

	public required int WidthPx { get; init; }

	public required int HeightPx { get; init; }
}
