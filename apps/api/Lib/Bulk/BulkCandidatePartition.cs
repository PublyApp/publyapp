namespace PublyApp.Api.Lib.Bulk;

internal static class BulkCandidatePartition {
	public static (List<TFailed> FailedItems, List<Guid> CandidateIds) Partition<
		TStatus, TFailed, TError
	>(
		IReadOnlyList<Guid> requestedIds,
		IReadOnlyDictionary<Guid, TStatus> statusById,
		TError notFoundError,
		Func<TStatus, TError?> statusError,
		Func<Guid, TError, TFailed> createFailedItem
	) where TError : class {
		var failedItems = new List<TFailed>();
		var candidateIds = new List<Guid>();
		foreach (var id in requestedIds) {
			if (!statusById.TryGetValue(id, out var status)) {
				failedItems.Add(createFailedItem(id, notFoundError));
				continue;
			}
			var error = statusError(status);
			if (error is not null) {
				failedItems.Add(createFailedItem(id, error));
				continue;
			}
			candidateIds.Add(id);
		}
		return (failedItems, candidateIds);
	}
}
