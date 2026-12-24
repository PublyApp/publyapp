using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Invitations.Audit;

/// <summary>
/// Audit actions written by the Invitations module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class InvitationAuditActions {
	public static class Invitation {
		public const string Created = "invitation.created";
		public const string Accepted = "invitation.accepted";
		public const string Revoked = "invitation.revoked";
		public const string Resent = "invitation.resent";
		public const string LinkRead = "invitation.link-read";
	}

	public static class Tenant {
		public static class Invitation {
			public const string Accepted = "tenant.invitation.accepted";
		}
	}
}
