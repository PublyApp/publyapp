using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json;
using System.Text.Json.Serialization;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.AuditLogs.Entities;

[Table("audit_logs")]
[Index(nameof(AuditLog.UserId), nameof(AuditLog.CreatedAt))]
[Index(nameof(AuditLog.Action), nameof(AuditLog.CreatedAt))]
[Index(nameof(AuditLog.TargetId))]
public class AuditLog : BaseAttributes, INoTenantEntity {
	private UserEntity? _User;

	/// <summary>
	/// The actor, when the event has one. Null for an event with no known
	/// account — a sign-in attempt for an email that matches no user — so the
	/// row can still record the attempt (IP, reason) without inventing an actor.
	/// </summary>
	[Column("user_id")]
	public Guid? UserId { get; set; }
	[JsonIgnore]
	public UserEntity? User {
		get { return this._User; }
		set { this._User = value; }
	}

	[Column("action")]
	public required string Action { get; set; }

	[Column("target_id")]
	public Guid? TargetId { get; set; }

	[Column("details")]
	public string? Details { get; set; }

	[Column("ip_address")]
	public string? IpAddress { get; set; }

	[Column("user_agent")]
	public string? UserAgent { get; set; }

	/// <summary>
	/// Single construction path for audit entries, shared by <c>AuditLogService</c> (which
	/// commits the entry on its own) and by domain services that must add the entry to the
	/// same transaction as the state change it records.
	/// </summary>
	public static AuditLog CreateEntry(
		Guid? userId,
		string action,
		Guid? targetId,
		object? details,
		string? ipAddress,
		string? userAgent
	) {
		return new AuditLog {
			UserId = userId,
			Action = action,
			TargetId = targetId,
			Details = details is not null
				? JsonSerializer.Serialize(details)
				: null,
			IpAddress = ipAddress,
			UserAgent = userAgent
		};
	}
}
