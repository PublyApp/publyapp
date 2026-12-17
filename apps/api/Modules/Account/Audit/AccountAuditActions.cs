using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Account.Audit;

/// <summary>
/// Audit actions written by the Account module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class AccountAuditActions {
	public static class Account {
		public static class Password {
			public const string Changed = "account.password.changed";
		}

		public static class Session {
			public const string Revoked = "account.session.revoked";
			public const string OthersRevoked = "account.session.others_revoked";
		}
	}
}
