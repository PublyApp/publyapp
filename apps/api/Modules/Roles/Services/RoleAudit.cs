using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The audit rows of a role change, shared by the staff and tenant role twins, added to
/// the change's own change tracker so the row and its only history become durable in the
/// same <c>SaveChanges</c> — and therefore the same transaction. Deliberately not
/// <c>IAuditLogService</c>, whose second save a cancellation could skip.
/// </summary>
internal static class RoleAudit {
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
	/// old/new pair keyed by the audit field name — the shape both role twins write.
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
