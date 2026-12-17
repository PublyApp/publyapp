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

	public const int UserAgentMaxLength = 256;

	/// <summary>
	/// The User-Agent header of the request that opened the session, truncated to
	/// <see cref="UserAgentMaxLength"/>. Untrusted client text: shown, never interpreted.
	/// Null when the client sent none or the session predates the column.
	/// </summary>
	public string? UserAgent { get; set; }

	/// <summary>
	/// Last time the session authenticated a request, refreshed at most every
	/// <see cref="LastSeenRefreshInterval"/>. Null until first refreshed.
	/// </summary>
	public DateTime? LastSeenAt { get; set; }

	public static readonly TimeSpan LastSeenRefreshInterval = TimeSpan.FromMinutes(5);

	/// <summary>The one rule that bounds a raw User-Agent header before it is stored.</summary>
	public static string? BoundUserAgent(string? raw) {
		var trimmed = raw?.Trim();
		if (string.IsNullOrEmpty(trimmed)) {
			return null;
		}

		if (trimmed.Length <= Session.UserAgentMaxLength) {
			return trimmed;
		}

		// Never end on the first half of a surrogate pair: a lone surrogate is not valid
		// UTF-8 and would make the insert (and so the sign-in) fail.
		var cut = char.IsHighSurrogate(trimmed[Session.UserAgentMaxLength - 1])
			? Session.UserAgentMaxLength - 1
			: Session.UserAgentMaxLength;
		return trimmed[..cut];
	}

	/// <summary>Whether the last-seen stamp is old enough to be written again.</summary>
	public bool IsLastSeenStale(DateTime utcNow) {
		return this.LastSeenAt is null || utcNow - this.LastSeenAt.Value >= Session.LastSeenRefreshInterval;
	}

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
