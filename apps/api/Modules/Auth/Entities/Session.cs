using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.Auth.Entities;

[Table("sessions")]
[Index(nameof(Session.Token), IsUnique = true)]
[Index(nameof(Session.ExpiresAt), nameof(Session.Id), Name = "ix_sessions_expires_at_id")]
public class Session : INoTenantEntity {
	private UserEntity? _User;

	[Key]
	[Column("id")]
	public Guid? Id { get; set; }

	[Column("created_at")]
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	[Column("updated_at")]
	public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

	[Column("user_id")]
	public required Guid UserId { get; set; }

	[JsonIgnore]
	public UserEntity User {
		get { return RequiredNavigation.Get(this._User, nameof(Session), nameof(this.User)); }
		set { this._User = value; }
	}

	[Column("token")]
	public required string Token { get; set; } = string.Empty;

	[Column("expires_at")]
	public required DateTime ExpiresAt { get; set; }

	[Column("is_impersonation")]
	public bool IsImpersonation { get; set; } = false;

	[Column("impersonating_staff_user_id")]
	public Guid? ImpersonatingStaffUserId { get; set; }

	[JsonIgnore]
	public UserEntity? ImpersonatingStaffUser { get; set; }

	[Column("impersonation_reason")]
	public string? ImpersonationReason { get; set; }

	[Column("impersonation_expires_at")]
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
