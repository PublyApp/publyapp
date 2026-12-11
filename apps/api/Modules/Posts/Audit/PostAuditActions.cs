using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Posts.Audit;

/// <summary>
/// Audit actions written by the Posts module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class PostAuditActions {
	public static class Post {
		public const string Created = "post.created";
		public const string Updated = "post.updated";
		public const string Deleted = "post.deleted";
	}
}
