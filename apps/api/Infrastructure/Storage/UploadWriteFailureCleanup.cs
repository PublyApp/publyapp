using PublyApp.Api.Modules.Uploads.Entities;

namespace PublyApp.Api.Infrastructure.Storage;

/// <summary>
/// The failure path shared by every upload handler that holds an
/// <see cref="UploadAdmissionScope"/> around a blob write: stamp what a failed
/// storage write attempted, try to delete the blob, then settle the reservation.
/// </summary>
internal static class UploadWriteFailureCleanup {
	/// <summary>
	/// A confirmed-cleanup failure releases the bytes back to every budget; an
	/// unconfirmed one keeps them accounted for via a Stored orphan row — never
	/// admitting more storage than this deployment can bound. The caller rethrows.
	/// </summary>
	/// <param name="logCleanupFailure">Logs a failed blob deletion (exception, blob path).</param>
	internal static async Task AbortAsync(
		UploadAdmissionScope admissionScope,
		UploadAsset asset,
		Exception failure,
		IFileStorage fileStorage,
		Action<Exception, string> logCleanupFailure
	) {
		var cleanupConfirmed = failure is StorageWriteException {
			CleanupConfirmed: true
		};
		if (failure is StorageWriteException storageWriteException) {
			asset.RelativePath = storageWriteException.RelativePath;
			// A StorageWriteException means a destination write was ATTEMPTED: the
			// blob's fate is unknown until cleanup confirms otherwise. Stamp
			// commit-pending so FailAsync keeps the bytes accounted for (Stored
			// orphan) instead of rolling the reservation away while bytes may
			// still exist on disk.
			admissionScope.MarkCommitPending();
		}

		var attemptedPath = asset.RelativePath;
		if (!string.IsNullOrEmpty(attemptedPath) && !cleanupConfirmed) {
			try {
				cleanupConfirmed = await fileStorage.DeleteAsync(
					attemptedPath, CancellationToken.None
				);
			} catch (Exception cleanupException) {
				logCleanupFailure(cleanupException, attemptedPath);
			}
		}

		await admissionScope.FailAsync(
			releaseBudget: cleanupConfirmed, CancellationToken.None
		);
	}
}
