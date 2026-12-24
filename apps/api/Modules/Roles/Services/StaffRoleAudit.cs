using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The audit rows of a staff role change, added to the change's own change tracker so
/// the row and its only history become durable in the same <c>SaveChanges</c> — and
/// therefore the same transaction. Same shape and reasoning as
/// <see cref="TenantRoleUserAudit"/>; deliberately not <c>IAuditLogService</c>, whose
/// second save a cancellation could skip.
/// </summary>
internal static class StaffRoleAudit {
	internal static void Add(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor,
		Guid actorUserId,
		string action,
		Guid targetId,
		object details
	) {
		var httpContext = httpContextAccessor.HttpContext;

		var auditLog = AuditLog.CreateEntry(
			userId: actorUserId,
			action: action,
			targetId: targetId,
			details: details,
			ipAddress: httpContext?.Connection.RemoteIpAddress?.ToString(),
			userAgent: httpContext?.Request.Headers.UserAgent.ToString()
		);

		_ = dbContext.AuditLog.Add(auditLog);
	}

	/// <summary>
	/// Records a submitted PATCH field only when its stored value really changed, as an
	/// old/new pair keyed by the audit field name — the shape the tenant role twin writes.
	/// </summary>
	internal static void AddIfChanged(
		Dictionary<string, object?> changed,
		string key,
		PatchField<string?> submitted,
		string? oldValue,
		string? newValue
	) {
		if (submitted.IsPresent && !string.Equals(oldValue, newValue, StringComparison.Ordinal)) {
			changed[key] = new { Old = oldValue, New = newValue };
		}
	}
}
