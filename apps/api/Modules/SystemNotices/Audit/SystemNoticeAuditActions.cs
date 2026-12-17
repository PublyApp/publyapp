using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.SystemNotices.Audit;

/// <summary>
/// Audit actions written by the SystemNotices module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class SystemNoticeAuditActions {
	public static class System {
		public static class Notice {
			public const string Created = "system.notice.created";
			public const string Updated = "system.notice.updated";
			public const string Deleted = "system.notice.deleted";
		}
	}
}
