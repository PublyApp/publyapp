using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;

using Xunit;

namespace PublyApp.Api.Tests.Helpers;

public sealed class CursorWalkAssertionsSpec {
	[Fact]
	public async Task ItShouldFollowTheCursorUntilTheLastPage() {
		var pages = new Queue<string>([
			"{\"data\":[\"a\"],\"nextCursor\":\"cursor-1\"}",
			"{\"data\":[\"b\"],\"nextCursor\":\"cursor-2\"}",
			"{\"data\":[\"c\"],\"nextCursor\":null}",
		]);
		var queries = new List<string?>();
		var tokens = new List<string?>();
		using var http = new HttpClient(
			new StubHttpMessageHandler(request => {
				queries.Add(request.RequestUri?.Query);
				tokens.Add(
					request.Headers.TryGetValues(
						TestConstants.SessionTokenHeader,
						out var values
					)
						? values.SingleOrDefault()
						: null
				);
				return JsonHttpResponse.Create(200, pages.Dequeue());
			})
		) {
			BaseAddress = new Uri("http://localhost"),
		};

		var items = await CursorWalkAssertions.WalkAllPagesAsync<Page, string>(
			http,
			"session-token",
			cursor => CursorWalkAssertions.AppendCursor("items?limit=1", cursor),
			page => page.Data,
			page => page.NextCursor
		);

		items.Should().Equal("a", "b", "c");
		queries.Should().Equal(
			"?limit=1",
			"?limit=1&cursor=cursor-1",
			"?limit=1&cursor=cursor-2"
		);
		tokens.Should().Equal("session-token", "session-token", "session-token");
	}

	[Fact]
	public async Task ItShouldGiveTheCursorToTheRequestFactory() {
		var pages = new Queue<string>([
			"{\"data\":[\"a\"],\"nextCursor\":\"cursor-1\"}",
			"{\"data\":[\"b\"],\"nextCursor\":null}",
		]);
		var cursors = new List<string?>();
		using var http = new HttpClient(
			new StubHttpMessageHandler(request => {
				cursors.Add(request.Headers.GetValues("X-Cursor").Single());
				return JsonHttpResponse.Create(200, pages.Dequeue());
			})
		) {
			BaseAddress = new Uri("http://localhost"),
		};

		var items = await CursorWalkAssertions.WalkAllPagesAsync<Page, string>(
			http,
			cursor => {
				var request = new HttpRequestMessage(
					HttpMethod.Get,
					CursorWalkAssertions.AppendCursor("items", cursor)
				);
				request.Headers.Add("X-Cursor", cursor ?? "none");
				return request;
			},
			page => page.Data,
			page => page.NextCursor
		);

		items.Should().Equal("a", "b");
		cursors.Should().Equal("none", "cursor-1");
	}

	[Fact]
	public async Task ItShouldFailWhenAPageIsNotOk() {
		// A valid page body on a 500 keeps JSON deserialization happy, so only the
		// status-code guard can fail the walk.
		using var http = new HttpClient(
			new StubHttpMessageHandler(_ => JsonHttpResponse.Create(
				(int)HttpStatusCode.InternalServerError,
				"""{"data":["a"],"nextCursor":null}"""
			))
		) {
			BaseAddress = new Uri("http://localhost"),
		};

		Func<Task> act = () => CursorWalkAssertions.WalkAllPagesAsync<Page, string>(
			http,
			"session-token",
			_ => "items",
			page => page.Data,
			page => page.NextCursor
		);

		await act.Should().ThrowAsync<Exception>().WithMessage("*OK*");
	}

	[Fact]
	public async Task ItShouldFailWhenAPageHasNoBody() {
		using var http = new HttpClient(
			new StubHttpMessageHandler(_ => JsonHttpResponse.Create(200, "null"))
		) {
			BaseAddress = new Uri("http://localhost"),
		};

		Func<Task> act = () => CursorWalkAssertions.WalkAllPagesAsync<Page, string>(
			http,
			"session-token",
			_ => "items",
			page => page.Data,
			page => page.NextCursor
		);

		await act.Should().ThrowAsync<Xunit.Sdk.NotNullException>();
	}

	[Fact]
	public async Task ItShouldFailAtThePageCapWhenTheCursorNeverEnds() {
		var calls = 0;
		using var http = new HttpClient(
			new StubHttpMessageHandler(_ => {
				calls++;
				if (calls > 150) {
					// Fail instead of hanging if the cap assertion disappears.
					throw new InvalidOperationException("the walk did not stop at the page cap");
				}
				return JsonHttpResponse.Create(
					200,
					"""{"data":[],"nextCursor":"same-cursor"}"""
				);
			})
		) {
			BaseAddress = new Uri("http://localhost"),
		};

		Func<Task> act = () => CursorWalkAssertions.WalkAllPagesAsync<Page, string>(
			http,
			"session-token",
			_ => "items",
			page => page.Data,
			page => page.NextCursor
		);

		await act.Should().ThrowAsync<Exception>()
			.WithMessage("*less than or equal to 100*");
	}

	[Theory]
	[InlineData("/items", null, "/items")]
	[InlineData("/items?limit=1", null, "/items?limit=1")]
	[InlineData("/items", "abc", "/items?cursor=abc")]
	[InlineData(
		"/items?limit=1",
		"a b/c",
		"/items?limit=1&cursor=a%20b%2Fc"
	)]
	public void ItShouldAppendTheCursorToTheUrl(
		string url, string? cursor, string expected
	) {
		CursorWalkAssertions.AppendCursor(url, cursor).Should().Be(expected);
	}

	[Fact]
	public void ItShouldReturnTheSeededRowsInVisitOrder() {
		string[] visited = ["extra", "b", "a", "c"];
		string[] seeded = ["a", "b"];
		string[] expected = ["b", "a"];

		var ordered = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visited,
			seeded,
			expected
		);

		ordered.Should().Equal("b", "a");
	}

	[Fact]
	public void ItShouldFailWhenARowIsVisitedTwice() {
		// The extra duplicates are not seeded, so only the uniqueness guard can fail;
		// the missing-row and order assertions still see ["a"].
		string[] visited = ["x", "x", "a"];
		string[] seeded = ["a"];
		string[] expected = ["a"];
		Action act = () => CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visited,
			seeded,
			expected
		);

		_ = act.Should().Throw<Exception>();
	}

	[Fact]
	public void ItShouldFailWhenASeededRowIsMissing() {
		string[] visited = ["a"];
		string[] seeded = ["a", "b"];
		string[] expected = ["a"];
		Action act = () => CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visited,
			seeded,
			expected
		);

		_ = act.Should().Throw<Exception>();
	}

	[Fact]
	public void ItShouldFailWhenTheObservedOrderDiffers() {
		string[] visited = ["a", "b"];
		string[] seeded = ["a", "b"];
		string[] expected = ["b", "a"];
		Action act = () => CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visited,
			seeded,
			expected
		);

		_ = act.Should().Throw<Exception>();
	}

	private sealed class Page {
		public List<string> Data { get; set; } = [];

		public string? NextCursor { get; set; }
	}
}
