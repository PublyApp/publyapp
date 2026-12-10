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

	/// <summary>
	/// The only tenant an impersonation session may act on, fixed when it is started.
	/// Null on ordinary sessions.
	/// </summary>
	public Guid? ImpersonatedTenantId { get; set; }

	/// <summary>
	/// Whether this session may act on <paramref name="tenantId"/>. Ordinary sessions are never
	/// restricted. An impersonation session is bound to the tenant it was started for and fails
	/// closed (no recorded tenant refuses everything). This is the single owner of that rule.
	/// </summary>
	public bool IsUsableForTenant(Guid tenantId) {
		return !this.IsImpersonation || this.ImpersonatedTenantId == tenantId;
	}

	/// <summary>
	/// Same rule for a raw header value: a missing or malformed tenant only passes an ordinary session.
	/// </summary>
	public bool IsUsableForTenant(string? requestedTenantId) {
		if (Guid.TryParse(requestedTenantId, out var requested)) {
			return this.IsUsableForTenant(requested);
		}

		return !this.IsImpersonation;
	}

	/// <summary>
	/// The staff surface is closed to impersonation sessions: they exist to act inside one tenant.
	/// </summary>
	public bool IsUsableOnStaffSurface() {
		return !this.IsImpersonation;
	}

	/// <summary>
	/// The one tenant this session is restricted to, or null when it is not restricted.
	/// </summary>
	public Guid? RestrictedTenantId() {
		return this.IsImpersonation ? this.ImpersonatedTenantId : null;
	}

	public bool IsImpersonationValid() {
		return this.IsImpersonation
			&& this.ImpersonationExpiresAt is not null
			&& this.ImpersonationExpiresAt.Value > DateTime.UtcNow;
	}
}
