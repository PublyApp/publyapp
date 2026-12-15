using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Audit;

/// <summary>
/// The audit entries of the tenant member lifecycle (suspend, reactivate, remove), whoever acts:
/// staff on behalf of a tenant or a member of that tenant. The entry carries the actor's user id,
/// so one writer serves both audiences and the stored shape cannot drift between them.
/// </summary>
public static class TenantUserAuditLogExtensions {
	public static Task LogTenantUserSuspendedAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid tenantId,
		TenantUserData userData,
		CancellationToken cancellationToken
	) {
		var userId = userData.User.GetRequiredId();
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: UserAuditActions.Tenant.User.Suspended,
				TargetId: userId,
				Details: new {
					TenantId = tenantId,
					UserId = userId,
					SuspendedByUserId = actorUserId,
					UserEmail = userData.User.Email,
					UserFullName = $"{userData.User.FirstName} {userData.User.LastName}".Trim()
				}
			),
			cancellationToken
		);
	}

	public static Task LogTenantUserReactivatedAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid tenantId,
		TenantUserData userData,
		CancellationToken cancellationToken
	) {
		var userId = userData.User.GetRequiredId();
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: UserAuditActions.Tenant.User.Reactivated,
				TargetId: userId,
				Details: new {
					TenantId = tenantId,
					UserId = userId,
					ReactivatedByUserId = actorUserId,
					UserEmail = userData.User.Email,
					UserFullName = $"{userData.User.FirstName} {userData.User.LastName}".Trim()
				}
			),
			cancellationToken
		);
	}

	public static Task LogTenantUserRemovedAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid tenantId,
		Guid userId,
		CancellationToken cancellationToken
	) {
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: UserAuditActions.Tenant.User.Removed,
				TargetId: userId,
				Details: new {
					TenantId = tenantId,
					TenantUserId = userId,
					RemovedByUserId = actorUserId
				}
			),
			cancellationToken
		);
	}
}
