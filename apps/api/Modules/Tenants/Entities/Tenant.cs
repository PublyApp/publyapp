using System.Linq.Expressions;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Tenants.Entities;

public class Tenant : BaseAttributes, INoTenantEntity {
	private string _Code = string.Empty;

	public required string Code {
		get { return this._Code; }
		set { this._Code = value.ToLowerInvariant(); }
	}

	public required string Name { get; set; }

	/// <summary>
	/// Specification of a tenant that may be used today: not soft-deleted and Active.
	/// </summary>
	public static Expression<Func<Tenant, bool>> IsUsable { get; } =
		t => !t.IsDeleted && t.Status == TenantStatus.Active;

	public string? LogoUrl { get; set; }

	// Tenant lifecycle. Soft deletion still uses BaseAttributes.IsDeleted.
	public TenantStatus Status { get; set; } = TenantStatus.Pending;

	public required int MaxUsers { get; set; }

	public string? LegalName { get; set; }

	public string? Description { get; set; }

	public string? WebsiteUrl { get; set; }

	public string? BillingEmail { get; set; }

	public string? SupportEmail { get; set; }

	public string? DefaultLocale { get; set; }

	public string? Timezone { get; set; }

	// Staff-internal operator notes. NEVER expose on tenant-scope responses.
	public string? Notes { get; set; }

	public DateTime? LastActivityAt { get; set; }

	// navigation properties
	[JsonIgnore]
	public ICollection<UserAccount> UserAccounts { get; set; } = [];
	[JsonIgnore]
	public ICollection<PublyApp.Api.Modules.Projects.Entities.Project> Projects { get; set; } = [];

	public static string GetStatusDescription(TenantStatus status) {
		return status switch {
			TenantStatus.Pending => nameof(TenantStatus.Pending),
			TenantStatus.Active => nameof(TenantStatus.Active),
			TenantStatus.Suspended => nameof(TenantStatus.Suspended),
			_ => "Unknown",
		};
	}

	public static TenantStatus? ParseStatus(string statusString) {
		if (string.Equals(statusString, nameof(TenantStatus.Pending), StringComparison.OrdinalIgnoreCase)) {
			return TenantStatus.Pending;
		}
		if (string.Equals(statusString, nameof(TenantStatus.Active), StringComparison.OrdinalIgnoreCase)) {
			return TenantStatus.Active;
		}
		if (string.Equals(statusString, nameof(TenantStatus.Suspended), StringComparison.OrdinalIgnoreCase)) {
			return TenantStatus.Suspended;
		}
		return null;
	}

	public static bool IsTenantActive(Tenant tenant) {
		return tenant.IsActive();
	}

	public bool IsPending() {
		return Tenant.IsPending(this.Status);
	}

	public bool IsActive() {
		return Tenant.IsActive(this.Status);
	}

	public bool IsSuspended() {
		return Tenant.IsSuspended(this.Status);
	}

	public static bool IsPending(TenantStatus status) {
		return status == TenantStatus.Pending;
	}

	public static bool IsActive(TenantStatus status) {
		return status == TenantStatus.Active;
	}

	public static bool IsSuspended(TenantStatus status) {
		return status == TenantStatus.Suspended;
	}

	public bool Suspend() {
		if (this.IsSuspended() || !this.IsActive()) {
			return false;
		}
		this.Status = TenantStatus.Suspended;
		return true;
	}

	public bool Reactivate() {
		if (!this.IsSuspended()) {
			return false;
		}
		this.Status = TenantStatus.Active;
		return true;
	}
}

[JsonConverter(typeof(JsonStringEnumConverter<TenantStatus>))]
public enum TenantStatus {
	Pending = 10,
	Active = 20,
	Suspended = 30,
}
