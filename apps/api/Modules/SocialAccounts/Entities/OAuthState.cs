using System.Text.Json.Serialization;


using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>
/// One pending OAuth authorization (#2174): the single-use <c>state</c> bound to
/// the tenant, the user who started it and the instance host. Only a SHA-256 of
/// the state is stored, so a database read cannot replay a pending flow.
/// </summary>
public class OAuthState : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(OAuthState), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required Guid UserId { get; set; }

	public required string StateHash { get; set; }

	// Which fediverse network this flow connects (Mastodon or Pixelfed, #2175).
	public SocialProvider Provider { get; set; } = SocialProvider.Mastodon;

	public required string InstanceHost { get; set; }

	// The PKCE code verifier (RFC 7636), encrypted: only the instance holds the matching
	// challenge, so this is the one secret that lets a stolen code be redeemed. Null when
	// the instance does not advertise PKCE (that flow runs without it, #2186).
	public string? ProtectedCodeVerifier { get; set; }

	// Set when the flow was started to reconnect this account: the callback must come back
	// as the same Mastodon identity, else it is refused instead of linking a different one.
	public Guid? ReconnectSocialAccountId { get; set; }

	public required DateTime ExpiresAt { get; set; }

	public DateTime? ConsumedAt { get; set; }
}
