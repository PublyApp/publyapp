using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>The one audit row of a member's role assignment, shared by every writer of it.</summary>
internal static class TenantRoleUserAudit {
	/// <summary>
	/// Adds the audit entry to the current change tracker so it is flushed by the same
	/// <c>SaveChanges</c> — and therefore the same transaction — as the junction mutation it
	/// records. Deliberately does not go through <c>IAuditLogService</c>: that would be a
	/// service-to-service dependency, and its own <c>SaveChanges</c> would make the audit a
	/// second commit that a cancellation could skip.
	/// </summary>
	internal static void Add(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor,
		Guid actorUserId,
		Guid tenantId,
		string action,
		TenantRoleAuditData roleAudit,
		TenantRoleMemberAuditData memberAudit
	) {
		var httpContext = httpContextAccessor.HttpContext;

		var auditLog = AuditLog.CreateEntry(
			userId: actorUserId,
			action: action,
			targetId: roleAudit.RoleId,
			details: new {
				TenantId = tenantId,
				RoleId = roleAudit.RoleId,
				RoleName = roleAudit.RoleName,
				IsDefault = roleAudit.IsDefault,
				UserAccountId = memberAudit.UserAccountId,
				UserId = memberAudit.UserId,
				IsFullAccess = memberAudit.IsFullAccess
			},
			ipAddress: httpContext?.Connection.RemoteIpAddress?.ToString(),
			userAgent: httpContext?.Request.Headers.UserAgent.ToString()
		);

		_ = dbContext.AuditLog.Add(auditLog);
	}
}
