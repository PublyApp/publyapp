namespace PublyApp.Api.Lib.Bulk;

internal static class BulkCandidatePartition {
	public static (List<TFailed> FailedItems, List<Guid> CandidateIds) Partition<
		TStatus, TFailed
	>(
		IReadOnlyList<Guid> requestedIds,
		IReadOnlyDictionary<Guid, TStatus> statusById,
		string notFoundError,
		Func<TStatus, string?> statusError,
		Func<Guid, string, TFailed> createFailedItem
	) {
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
