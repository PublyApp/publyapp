using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Lib;

namespace PublyApp.Api.Modules.Publishing.Entities;

/// <summary>
/// One (post, social account) delivery with its own lifecycle (Epic D §2). Status is
/// written ONLY by PublicationStatusTransitionService — the architecture guard fails
/// on any other writer. The idempotency key is derived deterministically from the row
/// id and rides the row so retries and the Bluesky record key can never disagree.
/// </summary>
public class Publication : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(Publication), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required Guid PostId { get; set; }

	public required Guid SocialAccountId { get; set; }

	public PublicationStatus Status { get; set; } = PublicationStatus.Scheduled;

	// Schedule value object, mapped as two columns: the exact instant the scheduler
	// claims on and the IANA zone every screen shows.
	public DateTime ScheduledAtUtc { get; set; }

	public required string ScheduledTimeZone { get; set; }

	// Populated once from the Bluesky create-record response (Epic D §2).
	public string? ExternalRecordId { get; set; }

	public string? ExternalUrl { get; set; }

	// Sanitised, ≤ 2 KB, human-readable failure cause — never empty on Failed/Paused,
	// never a secret, never a stack trace (transparent-failure rule).
	public string? LastError { get; set; }

	// Why the publication is Failed/Paused (#647); null on every other status.
	public PublicationFailureCategory? FailureCategory { get; set; }

	// Stable code for the sentence a failure carries (#2653); null when the category says it all.
	public PublicationFailureReason? FailureReason { get; set; }

	// Numbers the failure sentence needs (#2653): failing thread segment and thread length
	// (1-based), and the missing image (1-based). Null when the sentence has none.
	public int? FailureSegment { get; set; }

	public int? FailureSegmentTotal { get; set; }

	public int? FailureImage { get; set; }

	public int Attempts { get; set; }

	// Route snapshot (#2343): written in the same commit as the pre-write journal row,
	// so a crash after the external write can never leave it null. Null = Native.
	public Modules.SocialAccounts.Entities.DeliveryRoute? DeliveryRoute { get; set; }

	public Modules.Aggregators.Ports.AggregatorKind? AggregatorKind { get; set; }

	public Guid? AggregatorConnectionId { get; set; }

	// The aggregator's own post id: webhook correlation and the single reconcile read.
	public string? AggregatorPostId { get; set; }

	// The provider key of the NEXT write (PublicationIdempotencyKey): unchanged while an
	// earlier write may be online, so a retry collides instead of duplicating; a reported failure
	// parked for review already holds the key of the send a member may ask for. The job
	// enqueue dedup key is always the one derived from Id.
	public required string IdempotencyKey { get; set; }

	[JsonIgnore]
	public Post Post {
		get { return RequiredNavigation.Get(this._Post, nameof(Publication), nameof(this.Post)); }
		set { this._Post = value; }
	}
	private Post? _Post;

	[JsonIgnore]
	public Modules.SocialAccounts.Entities.SocialAccount SocialAccount {
		get {
			return RequiredNavigation.Get(
				this._SocialAccount, nameof(Publication), nameof(this.SocialAccount)
			);
		}
		set { this._SocialAccount = value; }
	}
	private Modules.SocialAccounts.Entities.SocialAccount? _SocialAccount;

	/// <summary>
	/// An aggregator holds the post and has not answered yet. A new run forgets the earlier
	/// post id first, so an id on an in-progress row always means this.
	/// </summary>
	public bool AwaitsAggregator() {
		return this.Status == PublicationStatus.InProgress && this.AggregatorPostId is not null;
	}

	/// <summary>
	/// A final answer about this post, even a failure, still changes the row: it waits for one, or
	/// it was parked for review because none came.
	/// </summary>
	public bool AwaitsResultOf(string aggregatorPostId) {
		return this.AggregatorPostId == aggregatorPostId
			&& (this.Status == PublicationStatus.InProgress
				|| (this.Status == PublicationStatus.Paused
					&& this.FailureCategory == PublicationFailureCategory.NeedsReview));
	}

	/// <summary>
	/// The post sent under the current key failed for good. The provider would keep answering with
	/// that failure, so the next write needs the following key.
	/// </summary>
	public void SpendIdempotencyKey() {
		this.IdempotencyKey = PublicationIdempotencyKey.After(this.IdempotencyKey);
	}

	/// <summary>Forgets everything a failure stored: cause, category, reason and its numbers.</summary>
	public void ClearFailure() {
		this.LastError = null;
		this.FailureCategory = null;
		this.FailureReason = null;
		this.FailureSegment = null;
		this.FailureSegmentTotal = null;
		this.FailureImage = null;
	}

	/// <summary>The stored failure numbers as one value.</summary>
	public PublicationFailureDetail FailureDetail() {
		return new PublicationFailureDetail(this.FailureSegment, this.FailureSegmentTotal, this.FailureImage);
	}
}
