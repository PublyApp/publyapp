using System.Linq.Expressions;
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

	// Stable code for a cause WE write (the front owns the sentence); null when the cause is
	// the provider's text in LastError. Cleared wherever the cause is cleared or replaced.
	public SocialAccountFailureReason? FailureReason { get; set; }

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

	// Specification: a disconnect the user chose (Revoked) is never downgraded to
	// NeedsReconnect by a failure. Shared by MarkNeedsReconnect and the set-based update that
	// cannot load the entity (session adapter), so the rule lives in one place. The one
	// exception is an explicit re-import of the account while the aggregator reports it
	// unusable (_ApplyAggregatorState): the member asked for it back.
	public static Expression<Func<SocialAccount, bool>> CanBeFlaggedForReconnect { get; } =
		account => account.Status != SocialAccountStatus.Revoked;

	/// <summary>The account is usable: fresh secret, no pending cause, success stamped.</summary>
	public void MarkConnected(
		SocialCredentialType credentialType,
		string protectedCredentials,
		DateTime utcNow
	) {
		this.CredentialType = credentialType;
		this.ProtectedCredentials = protectedCredentials;
		this.Status = SocialAccountStatus.Active;
		this.LastError = null;
		this.FailureReason = null;
		this.LastSuccessAt = utcNow;
	}

	/// <summary>
	/// A platform account reached through an aggregator (#2343). The platform's own id is not
	/// known yet, so the aggregator's id stands in as the provisional external id.
	/// </summary>
	public static SocialAccount ImportedFromAggregator(
		Guid tenantId,
		SocialProvider provider,
		Modules.Aggregators.Ports.AggregatorKind kind,
		string aggregatorAccountId,
		string handle,
		DateTime utcNow,
		SocialAccountFailureReason? unusableBecause
	) {
		var account = new SocialAccount {
			TenantId = tenantId,
			Provider = provider,
			ExternalAccountId = aggregatorAccountId,
			DisplayHandle = handle,
			ProtectedCredentials = string.Empty,
			DeliveryRoute = DeliveryRoute.Aggregator,
			AggregatorKind = kind,
			AggregatorAccountId = aggregatorAccountId,
		};
		account._ApplyAggregatorState(utcNow, unusableBecause);
		return account;
	}

	/// <summary>True when this row is delivered through <paramref name="kind"/> right now.</summary>
	public bool IsReachedThrough(Modules.Aggregators.Ports.AggregatorKind kind) {
		return this.DeliveryRoute == DeliveryRoute.Aggregator && this.AggregatorKind == kind;
	}

	/// <summary>
	/// Re-import: the aggregator's current handle. A removed or flagged account is live again
	/// unless the aggregator itself says the account needs reconnection there.
	/// </summary>
	public void RefreshFromAggregator(string handle, DateTime utcNow, SocialAccountFailureReason? unusableBecause) {
		this.DisplayHandle = handle;
		this._ApplyAggregatorState(utcNow, unusableBecause);
	}

	// Never stamps a success for an account the aggregator says cannot publish. The cause is a
	// stable code (FailureReason), not a sentence: the front writes the words in the user's language.
	private void _ApplyAggregatorState(DateTime utcNow, SocialAccountFailureReason? unusableBecause) {
		if (unusableBecause is not { } reason) {
			this.MarkConnected(SocialCredentialType.Aggregated, string.Empty, utcNow);
			return;
		}

		this.CredentialType = SocialCredentialType.Aggregated;
		this.ProtectedCredentials = string.Empty;
		this.Status = SocialAccountStatus.NeedsReconnect;
		this.LastError = null;
		this.FailureReason = reason;
	}

	/// <summary>Flags the account for reconnection; false (and untouched) when Revoked.</summary>
	public bool MarkNeedsReconnect(string sanitisedCause) {
		if (!SocialAccount._CanBeFlaggedForReconnect(this)) {
			return false;
		}

		this.Status = SocialAccountStatus.NeedsReconnect;
		this.LastError = sanitisedCause;
		this.FailureReason = null;
		return true;
	}

	/// <summary>User-chosen disconnect: Revoked, secret erased, no pending cause.</summary>
	public void Revoke() {
		this.Status = SocialAccountStatus.Revoked;
		this.ProtectedCredentials = string.Empty;
		this.LastError = null;
		this.FailureReason = null;
	}

	public void RecordSuccess(DateTime utcNow) {
		this.LastSuccessAt = utcNow;
	}

	private static readonly Func<SocialAccount, bool> _CanBeFlaggedForReconnect =
		SocialAccount.CanBeFlaggedForReconnect.Compile();

	// Safe before the entity is saved (Id is null pre-insert). Used by the junction
	// constructor in the VisibleIn test without a persisted row.
	internal Guid SafeId() {
		return this.Id ?? Guid.Empty;
	}
}
