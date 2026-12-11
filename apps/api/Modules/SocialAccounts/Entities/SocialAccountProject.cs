using System.Text.Json.Serialization;

using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>
/// Pure junction: links a social account to the projects it may post in.
/// Empty set = visible everywhere in the tenant; non-empty = visible only there
/// (Epic C §2). Composite PK of the two FKs; unassignment hard-deletes the row.
/// </summary>
public class SocialAccountProject : INoTenantEntity {
	public Guid SocialAccountId { get; set; }

	private SocialAccount? _SocialAccount;
	[JsonIgnore]
	public SocialAccount SocialAccount {
		get { return RequiredNavigation.Get(this._SocialAccount, nameof(SocialAccountProject), nameof(this.SocialAccount)); }
		set { this._SocialAccount = value; }
	}

	public Guid ProjectId { get; set; }

	private PublyApp.Api.Modules.Projects.Entities.Project? _Project;
	[JsonIgnore]
	public PublyApp.Api.Modules.Projects.Entities.Project Project {
		get { return RequiredNavigation.Get(this._Project, nameof(SocialAccountProject), nameof(this.Project)); }
		set { this._Project = value; }
	}

	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
