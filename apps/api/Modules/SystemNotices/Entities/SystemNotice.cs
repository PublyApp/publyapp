using System.Text.Json.Serialization;

using PublyApp.Api.Data;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.SystemNotices.Entities;

public class SystemNotice : BaseAttributes, INoTenantEntity {
	private UserEntity? _CreatedByStaff;

	public required NoticeSeverity Severity { get; set; }

	public required string Title { get; set; }

	public required string Message { get; set; }

	public required DateTime StartsAt { get; set; }

	public DateTime? ExpiresAt { get; set; }

	public required Guid CreatedByStaffId { get; set; }
	[JsonIgnore]
	public UserEntity CreatedByStaff {
		get { return RequiredNavigation.Get(this._CreatedByStaff, nameof(SystemNotice), nameof(this.CreatedByStaff)); }
		set { this._CreatedByStaff = value; }
	}

	public bool IsActive() {
		var now = DateTime.UtcNow;
		return !this.IsDeleted
			&& this.StartsAt <= now
			&& (this.ExpiresAt is null || this.ExpiresAt > now);
	}

	public static NoticeSeverity? ParseSeverity(
		string severity
	) {
		var isInfo = string.Equals(
			severity, "info",
			StringComparison.OrdinalIgnoreCase
		);
		if (isInfo) {
			return NoticeSeverity.Info;
		}
		var isWarning = string.Equals(
			severity, "warning",
			StringComparison.OrdinalIgnoreCase
		);
		if (isWarning) {
			return NoticeSeverity.Warning;
		}
		var isCritical = string.Equals(
			severity, "critical",
			StringComparison.OrdinalIgnoreCase
		);
		if (isCritical) {
			return NoticeSeverity.Critical;
		}
		return null;
	}
}

public enum NoticeSeverity {
	Info = 0,
	Warning = 1,
	Critical = 2,
}
