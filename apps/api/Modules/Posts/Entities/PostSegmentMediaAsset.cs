using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Posts.Entities;

/// <summary>
/// One image attached to a FOLLOW-UP segment of a thread (#2181), up to the registry cap,
/// ordered by <see cref="Position"/> (0-based, contiguous among live rows of the segment).
/// Its own table on purpose: an older app version that knows only <c>post_media_assets</c>
/// never sees these rows as the post's images (expand/contract safe). The blob lives in the
/// shared uploads pipeline exactly like <see cref="PostMediaAsset"/>.
/// </summary>
public class PostSegmentMediaAsset : BaseAttributes, ITenantEntity, IPostImage {
	private Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(PostSegmentMediaAsset), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required Guid PostId { get; set; }
	[JsonIgnore]
	public Post Post {
		get { return RequiredNavigation.Get(this._Post, nameof(PostSegmentMediaAsset), nameof(this.Post)); }
		set { this._Post = value; }
	}
	private Post? _Post;

	public required Guid SegmentId { get; set; }

	/// <summary>0-based display/publish order among the segment's live images.</summary>
	public int Position { get; set; }

	/// <summary>Storage-relative path owned by the uploads pipeline (blob referenced, never copied).</summary>
	public required string RelativePath { get; set; }

	public required string ContentType { get; set; }

	/// <summary>Accessibility text supplied by the user; nullable by design.</summary>
	public string? AltText { get; set; }

	/// <summary>Intrinsic pixel width read from the image header at attach time.</summary>
	public int WidthPx { get; set; }

	/// <summary>Intrinsic pixel height read from the image header at attach time.</summary>
	public int HeightPx { get; set; }

	public long SizeBytes { get; set; }

	public required Guid UploadedByUserId { get; set; }
}
