using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Projects.Entities;

public class Project : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(Project), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required string Name { get; set; }

	public string? Description { get; set; }

	public string? BrandIdentity { get; set; } // JSON or text field for brand info

	// Project lifecycle. Removing a project uses soft-delete audit fields, not Inactive.
	public ProjectStatus Status { get; set; } = ProjectStatus.Active;

	// Navigation properties
	[JsonIgnore]
	public ICollection<UserAccount> UserAccounts { get; set; } = [];
	[JsonIgnore]
	public ICollection<Role> Roles { get; set; } = [];

	public static string GetStatusDescription(ProjectStatus status) {
		return status switch {
			ProjectStatus.Active => nameof(ProjectStatus.Active),
			ProjectStatus.Inactive => nameof(ProjectStatus.Inactive),
			_ => "Unknown",
		};
	}

	public static ProjectStatus? ParseStatus(string statusString) {
		if (string.Equals(statusString, nameof(ProjectStatus.Active), StringComparison.OrdinalIgnoreCase)) {
			return ProjectStatus.Active;
		}
		if (string.Equals(statusString, nameof(ProjectStatus.Inactive), StringComparison.OrdinalIgnoreCase)) {
			return ProjectStatus.Inactive;
		}
		return null;
	}

	public bool IsActive() {
		return Project.IsActive(this.Status);
	}

	public bool IsInactive() {
		return Project.IsInactive(this.Status);
	}

	public static bool IsActive(ProjectStatus status) {
		return status == ProjectStatus.Active;
	}

	public static bool IsInactive(ProjectStatus status) {
		return status == ProjectStatus.Inactive;
	}
}

public enum ProjectStatus {
	Active = 10,
	Inactive = 20,
}
