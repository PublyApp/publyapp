using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Auth.Audit;

/// <summary>
/// Audit actions written by the Auth module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class AuthAuditActions {
	public static class Auth {
		public static class Login {
			public const string Succeeded = "auth.login.succeeded";
			public const string Failed = "auth.login.failed";
		}
	}
}
