using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Invitations.Audit;

/// <summary>
/// The audit entries of a single tenant invitation (issued, revoked, resent), written the same way
/// by whoever acts (staff on behalf of a tenant, or a tenant member for their own tenant).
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

	public static Task LogTenantInvitationRevokedAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid invitationId,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: InvitationAuditActions.Invitation.Revoked,
				TargetId: invitationId,
				Details: new { TenantId = tenantId, Scope = "Tenant" }
			),
			cancellationToken
		);
	}

	public static Task LogTenantInvitationResentAsync(
		this IAuditLogService auditLogService,
		Guid actorUserId,
		Guid invitationId,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		return auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: actorUserId,
				Action: InvitationAuditActions.Invitation.Resent,
				TargetId: invitationId,
				Details: new { TenantId = tenantId, Scope = "Tenant" }
			),
			cancellationToken
		);
	}
}
