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

	// Publishing/scheduling lifecycle. Removing a post uses soft-delete audit
	// fields, not a terminal status; scheduling/publishing flows ship later.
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
/// Post lifecycle. Draft is the only state this packet writes; Scheduled and
/// Published exist so the model can carry the later publishing waves without a
/// second enum migration.
/// </summary>
public enum PostStatus {
	Draft = 10,
	Scheduled = 20,
	Published = 30,
}
