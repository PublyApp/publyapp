using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Impersonations.Audit;

/// <summary>
/// Audit actions written by the Impersonations module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class ImpersonationAuditActions {
	public static class Impersonation {
		public const string Started = "impersonation.started";
		public const string Ended = "impersonation.ended";
	}
}
