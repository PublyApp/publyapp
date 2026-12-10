using System.Text.Json.Serialization;

using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public class SocialAccount : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(SocialAccount), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public SocialProvider Provider { get; set; } = SocialProvider.Bluesky;

	// Bluesky DID — stable when the handle changes (Epic C §2).
	public required string ExternalAccountId { get; set; }

	public required string DisplayHandle { get; set; }

	public SocialCredentialType CredentialType { get; set; } = SocialCredentialType.AppPassword;

	// Opaque blob, encrypted with the provider-specific Data Protection purpose.
	// Never returned by any API, never logged (Epic C §4).
	public required string ProtectedCredentials { get; set; }

	public SocialAccountStatus Status { get; set; } = SocialAccountStatus.Active;

	public DateTime? LastSuccessAt { get; set; }

	public string? LastError { get; set; }

	// Instance-specific limits discovered at connect time (CapabilityOverrides JSON),
	// overlaid on the provider defaults while fresh (#2173). Null = defaults only.
	public string? CapabilityOverrides { get; set; }

	public DateTime? CapabilityRefreshedAt { get; set; }

	// Who sees the posts published to this account (Mastodon / Pixelfed, #2186).
	// Defaults to public, the behaviour before the setting existed.
	public SocialPostVisibility DefaultVisibility { get; set; } = SocialPostVisibility.Public;

	// The route we use to reach the platform account (#2343). Every row created before
	// aggregators is Native; the route is changeable without touching history.
	public DeliveryRoute DeliveryRoute { get; set; } = DeliveryRoute.Native;

	// Retained as a read-only link when an account moves back to Native.
	public Modules.Aggregators.Ports.AggregatorKind? AggregatorKind { get; set; }

	public string? AggregatorAccountId { get; set; }

	// Populated by the service from SocialAccountProject rows; not mapped to a column.
	// VisibleIn (Task 6) reads this to decide per-project visibility.
	public List<SocialAccountProject> Projects { get; set; } = [];

	// Safe before the entity is saved (Id is null pre-insert). Used by the junction
	// constructor in the VisibleIn test without a persisted row.
	internal Guid SafeId() {
		return this.Id ?? Guid.Empty;
	}
}
