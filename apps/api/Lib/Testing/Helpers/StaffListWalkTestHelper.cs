using FluentAssertions;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// The cursor-walk shape shared by the staff list specs: follow
/// <c>NextCursor</c> one page at a time and assert the visited order. The page
/// body is passed as a delegate so each spec keeps its own response DTO.
/// </summary>
internal static class StaffListWalkTestHelper {
	/// <summary>Walks every page through <paramref name="fetchPage"/>.</summary>
	public static async Task<List<TItem>> WalkAllPagesAsync<TItem>(
		Func<string?, Task<(IReadOnlyList<TItem> Data, string? NextCursor)>> fetchPage
	) {
		var items = new List<TItem>();
		string? cursor = null;
		var pages = 0;

		do {
			var page = await fetchPage(cursor);
			pages++;
			items.AddRange(page.Data);
			cursor = page.NextCursor;

			// Guard against an infinite loop if the cursor filter regresses.
			pages.Should().BeLessOrEqualTo(100);
		} while (cursor is not null);

		return items;
	}

	/// <summary>
	/// Asserts the walk visited every seeded row exactly once and returns the
	/// visited subset in the order the API returned it.
	/// </summary>
	public static List<TId> ShouldVisitEachOnceInOrder<TId>(
		IEnumerable<TId> visitedIds,
		IReadOnlyCollection<TId> seededIds,
		IEnumerable<TId> expectedOrder
	) {
		var visited = visitedIds.ToList();
		visited.Should().OnlyHaveUniqueItems();
		visited.Should().Contain(seededIds);

		var visitedOrder = visited
			.Where(seededIds.Contains)
			.ToList();
		visitedOrder.Should().Equal(expectedOrder);
		return visitedOrder;
	}
}
