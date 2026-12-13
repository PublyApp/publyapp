using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Posts.Entities;

public class Post : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(Post), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public Guid? ProjectId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Projects.Entities.Project? Project { get; set; }

	public required string Body { get; set; }

	// LEGACY, never read: the post status is DERIVED from its publications
	// (PostStatusDerivation, Epic D §2) and never served from this column. Still
	// written as Draft only because the column is NOT NULL; dropped in a follow-up
	// (expand/contract). Removing a post uses soft-delete audit fields.
	public PostStatus Status { get; set; } = PostStatus.Draft;

	public required Guid CreatedByUserId { get; set; }
	[JsonIgnore]
	public User CreatedByUser {
		get { return RequiredNavigation.Get(this._CreatedByUser, nameof(Post), nameof(this.CreatedByUser)); }
		set { this._CreatedByUser = value; }
	}
	private User? _CreatedByUser;
}

/// <summary>
/// LEGACY stored value, always Draft and never read: the served status is
/// <c>DerivedPostStatus</c> (from the post's publications). Kept only until the
/// <c>posts.status</c> column is dropped.
/// </summary>
public enum PostStatus {
	Draft = 10,
	Scheduled = 20,
	Published = 30,
}
