using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.Uploads.Audit;

/// <summary>
/// Audit actions written by the Uploads module. Stored values are persisted contract.
/// </summary>
[AuditActionsDeclaration]
public static class UploadAuditActions {
	public static class Upload {
		public const string Created = "upload.created";

		public static class Asset {
			// Emitted by the upload-orphan-reclaim system job when it physically deletes an
			// orphaned blob and releases its budget bytes — the asset row itself is flipped
			// to Deleted, so this audit entry is the only durable record of the reclamation.
			public const string Deleted = "upload.asset.deleted";
		}
	}
}
