using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Posts.Entities;

namespace PublyApp.Api.Modules.Publishing.Entities;

/// <summary>
/// One (post, social account) delivery with its own lifecycle (Epic D §2). Status is
/// written ONLY by PublicationStatusTransitionService — the architecture guard fails
/// on any other writer. The idempotency key is derived deterministically from the row
/// id and rides the row so retries and the Bluesky record key can never disagree.
/// </summary>
[Table("publications")]
public class Publication : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	[Column("tenant_id")]
	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(Publication), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	[Column("post_id")]
	public required Guid PostId { get; set; }

	[Column("social_account_id")]
	public required Guid SocialAccountId { get; set; }

	[Column("status")]
	public PublicationStatus Status { get; set; } = PublicationStatus.Scheduled;

	// Schedule value object, mapped as two columns: the exact instant the scheduler
	// claims on and the IANA zone every screen shows.
	[Column("scheduled_at_utc")]
	public DateTime ScheduledAtUtc { get; set; }

	[Column("scheduled_time_zone")]
	public required string ScheduledTimeZone { get; set; }

	// Populated once from the Bluesky create-record response (Epic D §2).
	[Column("external_record_id")]
	public string? ExternalRecordId { get; set; }

	[Column("external_url")]
	public string? ExternalUrl { get; set; }

	// Sanitised, ≤ 2 KB, human-readable failure cause — never empty on Failed/Paused,
	// never a secret, never a stack trace (transparent-failure rule).
	[Column("last_error")]
	public string? LastError { get; set; }

	// Why the publication is Failed/Paused (#647); null on every other status.
	[Column("failure_category")]
	public PublicationFailureCategory? FailureCategory { get; set; }

	// Stable code for the sentence a failure carries (#2653); null when the category says it all.
	[Column("failure_reason")]
	public PublicationFailureReason? FailureReason { get; set; }

	// Numbers the failure sentence needs (#2653): failing thread segment and thread length
	// (1-based), and the missing image (1-based). Null when the sentence has none.
	[Column("failure_segment")]
	public int? FailureSegment { get; set; }

	[Column("failure_segment_total")]
	public int? FailureSegmentTotal { get; set; }

	[Column("failure_image")]
	public int? FailureImage { get; set; }

	[Column("attempts")]
	public int Attempts { get; set; }

	// Route snapshot (#2343): written in the same commit as the pre-write journal row,
	// so a crash after the external write can never leave it null. Null = Native.
	[Column("delivery_route")]
	public Modules.SocialAccounts.Entities.DeliveryRoute? DeliveryRoute { get; set; }

	[Column("aggregator_kind")]
	public Modules.Aggregators.Ports.AggregatorKind? AggregatorKind { get; set; }

	[Column("aggregator_connection_id")]
	public Guid? AggregatorConnectionId { get; set; }

	// The aggregator's own post id: webhook correlation and the single reconcile read.
	[Column("aggregator_post_id")]
	public string? AggregatorPostId { get; set; }

	// Deterministic from Id (PublicationIdempotencyKey); used as the job enqueue
	// dedup key AND as the Bluesky record key suffix so a retry after a timeout
	// collides instead of duplicating.
	[Column("idempotency_key")]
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

/// <summary>
/// Wire formatting for publication status (snake_case wire values per repo rule).
/// </summary>
public static class PublicationWire {
	public static string FormatStatus(PublicationStatus status) {
		return status switch {
			PublicationStatus.Scheduled => "scheduled",
			PublicationStatus.InProgress => "in_progress",
			PublicationStatus.Published => "published",
			PublicationStatus.Failed => "failed",
			PublicationStatus.Paused => "paused",
			_ => throw new ArgumentOutOfRangeException(
				nameof(status), status, "Unhandled PublicationStatus"
			),
		};
	}
}
