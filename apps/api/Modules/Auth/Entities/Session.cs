using System.Text.Json.Serialization;

using PublyApp.Api.Data;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.Auth.Entities;

public class Session : INoTenantEntity {
	private UserEntity? _User;

	public Guid? Id { get; set; }

	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

	public required Guid UserId { get; set; }

	[JsonIgnore]
	public UserEntity User {
		get { return RequiredNavigation.Get(this._User, nameof(Session), nameof(this.User)); }
		set { this._User = value; }
	}

	public required string Token { get; set; } = string.Empty;

	public required DateTime ExpiresAt { get; set; }

	public bool IsImpersonation { get; set; } = false;

	public Guid? ImpersonatingStaffUserId { get; set; }

	[JsonIgnore]
	public UserEntity? ImpersonatingStaffUser { get; set; }

	public string? ImpersonationReason { get; set; }

	public DateTime? ImpersonationExpiresAt { get; set; }

	public bool IsImpersonationValid() {
		return this.IsImpersonation
			&& this.ImpersonationExpiresAt is not null
			&& this.ImpersonationExpiresAt.Value > DateTime.UtcNow;
	}
}
