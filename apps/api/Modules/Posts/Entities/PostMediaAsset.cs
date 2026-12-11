using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Posts.Entities;

/// <summary>
/// One image attached to a Post (lane 639, epic #629 wave B3; widened to an
/// ordered list of up to four by #2170). Order is <see cref="Position"/>
/// (0-based, contiguous among live rows); the partial unique index on
/// (<c>post_id</c>, <c>position</c>) WHERE is_deleted = false (see
/// <see cref="PostMediaAssetConfiguration"/>) keeps it unambiguous.
///
/// The blob itself lives in the shared uploads pipeline: <see cref="RelativePath"/>
/// points at an <c>UploadAsset</c>-managed file served under <c>/files</c>, and
/// its reference count was acquired BEFORE this row commits (same #807 F5
/// discipline as every other served URL). Deleting the owning post hard-deletes
/// this row and releases that reference inside the same unit of work.
/// </summary>
public class PostMediaAsset : BaseAttributes, ITenantEntity, IPostImage {
	private Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(PostMediaAsset), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required Guid PostId { get; set; }
	[JsonIgnore]
	public Post Post {
		get { return RequiredNavigation.Get(this._Post, nameof(PostMediaAsset), nameof(this.Post)); }
		set { this._Post = value; }
	}
	private Post? _Post;

	/// <summary>0-based display/publish order among the post's live images.</summary>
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
