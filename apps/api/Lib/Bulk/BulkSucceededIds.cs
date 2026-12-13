namespace PublyApp.Api.Lib.Bulk;

internal static class BulkSucceededIds {
	public static List<Guid> ExceptFailed<TFailedItem>(
		IReadOnlyList<Guid> requestedIds,
		IEnumerable<TFailedItem> failedItems,
		Func<TFailedItem, Guid> selectFailedId
	) {
		var failedIds = failedItems.Select(selectFailedId).ToHashSet();
		return requestedIds.Where(id => !failedIds.Contains(id)).ToList();
	}
}
