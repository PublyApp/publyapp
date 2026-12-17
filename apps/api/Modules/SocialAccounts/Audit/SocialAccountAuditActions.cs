using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.SocialAccounts.Audit;

/// <summary>
/// Audit actions written by the SocialAccounts module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class SocialAccountAuditActions {
	public static class Socialaccount {
		// Social-account lifecycle (Epic C): connect/reconnect never log the app
		// password — details carry handle/DID/project ids only.
		public const string Connected = "socialaccount.connected";
		public const string Reconnected = "socialaccount.reconnected";
		public const string Disconnected = "socialaccount.disconnected";

		public static class Projects {
			public const string Set = "socialaccount.projects.set";
		}

		public static class Visibility {
			// #2186: the default visibility of a Mastodon / Pixelfed account changed — the word only.
			public const string Set = "socialaccount.visibility.set";
		}
	}
}
