using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Publishing.Audit;

/// <summary>
/// Audit actions written by the Publishing module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class PublishingAuditActions {
	public static class Publication {
		// D3 scheduling lifecycle (Epic D §2).
		public const string Scheduled = "publication.scheduled";
		public const string Rescheduled = "publication.rescheduled";
		// #647: the actor re-queued a Failed/Paused publication — ids only.
		public const string Retried = "publication.retried";
		// #2172: per-destination content overrides set / reset on a publication.
		public const string RenditionUpdated = "publication.rendition_updated";
		public const string RenditionReset = "publication.rendition_reset";
		// #2176: the actor confirmed a needs-review publication is on the provider — ids only.
		public const string MarkedPublished = "publication.marked-published";

		public static class Schedule {
			public const string Cancelled = "publication.schedule.cancelled";
		}
	}

	public static class Post {
		public static class PublishNow {
			// Epic D (publish-now): the actor asked for immediate publishing through the
			// job queue — details carry tenant/post/account/publication ids only.
			public const string Started = "post.publish-now.started";
		}
	}
}
