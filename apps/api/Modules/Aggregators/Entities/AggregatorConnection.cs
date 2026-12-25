using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Aggregators.Ports;

namespace PublyApp.Api.Modules.Aggregators.Entities;

public enum AggregatorConnectionStatus {
	Active = 0,
	Invalid = 1,
}

/// <summary>An organisation's own key for one aggregator. The key is encrypted and never returned.</summary>
public class AggregatorConnection : BaseAttributes, ITenantEntity {
	private PublyApp.Api.Modules.Tenants.Entities.Tenant? _Tenant;

	public required Guid TenantId { get; set; }
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant Tenant {
		get { return RequiredNavigation.Get(this._Tenant, nameof(AggregatorConnection), nameof(this.Tenant)); }
		set { this._Tenant = value; }
	}

	public required AggregatorKind Kind { get; set; }

	// Data Protection blob, purpose "aggregator-<kind>-v1". Never returned, never logged.
	public required string ProtectedApiKey { get; set; }

	// Last 4 characters, plain: the only part of the key the API ever shows.
	public required string KeyHint { get; set; }

	public AggregatorConnectionStatus Status { get; set; } = AggregatorConnectionStatus.Active;

	public DateTime? LastCheckedAt { get; set; }

	public string? LastError { get; set; }

	// Data Protection blob, its own purpose. Signs the deliveries of this connection only;
	// null until a webhook is asked for. Never returned, never logged.
	[JsonIgnore]
	public string? ProtectedWebhookSecret { get; set; }

	// The aggregator's own id of the webhook it registered for this connection.
	public string? AggregatorWebhookId { get; set; }

	// Why the aggregator does not report results to us; null when it does or was never asked.
	public AggregatorWebhookFailure? WebhookFailure { get; set; }

	/// <summary>The aggregator reports the results of our posts to us.</summary>
	public bool ReportsResults() {
		return this.AggregatorWebhookId is not null && this.WebhookFailure is null;
	}
}
