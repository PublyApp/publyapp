using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Invitations.Audit;

/// <summary>
/// The one audit entry written when a single tenant invitation is issued, whoever issued it
/// (staff on behalf of a tenant, or a tenant member for their own tenant).
/// </summary>
public static class TenantInvitationAuditLogExtensions {
	public static Task LogTenantInvitationCreatedAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid invitationId,
		string email,
		Guid tenantId,
		IReadOnlyList<Guid> roleIds,
		CancellationToken cancellationToken
	) {
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: InvitationAuditActions.Invitation.Created,
				TargetId: invitationId,
				Details: new {
					Email = email,
					TenantId = tenantId,
					RoleIds = roleIds,
					Scope = "Tenant"
				}
			),
			cancellationToken
		);
	}
}
