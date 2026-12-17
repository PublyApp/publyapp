using System.Net;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// The cursor page-walk template shared by the list specs: follow
/// <c>NextCursor</c> one page at a time, then assert the seeded rows were
/// visited exactly once in production order. Each spec supplies the request
/// and the page projection; the skeleton and its assertions live here once.
/// </summary>
internal static class CursorWalkAssertions {
	/// <summary>
	/// Walks every page by calling <paramref name="requestForCursor"/> for each
	/// cursor, asserting 200 OK and a non-null body per page.
	/// </summary>
	public static async Task<List<TItem>> WalkAllPagesAsync<TResponse, TItem>(
		HttpClient http,
		Func<string?, HttpRequestMessage> requestForCursor,
		Func<TResponse, IReadOnlyList<TItem>> selectData,
		Func<TResponse, string?> selectNextCursor
	) where TResponse : class {
		var items = new List<TItem>();
		string? cursor = null;
		var pages = 0;

		do {
			using var request = requestForCursor(cursor);
			using var response = await http.SendAsync(request);
			response.StatusCode.Should().Be(HttpStatusCode.OK);

			var page = await response.Content.ReadFromJsonAsync<TResponse>();
			Assert.NotNull(page);
			pages++;
			items.AddRange(selectData(page));
			cursor = selectNextCursor(page);

			// Guard against an infinite loop if the cursor filter regresses.
			pages.Should().BeLessOrEqualTo(100);
		} while (cursor is not null);

		return items;
	}

	/// <summary>
	/// Session-only sibling: builds each GET from the cursor URL and the
	/// session token.
	/// </summary>
	public static async Task<List<TItem>> WalkAllPagesAsync<TResponse, TItem>(
		HttpClient http,
		string sessionToken,
		Func<string?, string> urlForCursor,
		Func<TResponse, IReadOnlyList<TItem>> selectData,
		Func<TResponse, string?> selectNextCursor
	) where TResponse : class {
		return await CursorWalkAssertions.WalkAllPagesAsync<TResponse, TItem>(
			http,
			cursor => new HttpRequestMessage(HttpMethod.Get, urlForCursor(cursor))
				.WithSessionToken(sessionToken),
			selectData,
			selectNextCursor
		);
	}

	/// <summary>Appends the cursor query parameter to a URL that already has a query string.</summary>
	public static string AppendCursor(string url, string? cursor) {
		if (cursor is null) {
			return url;
		}

		var separator = url.Contains('?') ? '&' : '?';
		return $"{url}{separator}cursor={Uri.EscapeDataString(cursor)}";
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
