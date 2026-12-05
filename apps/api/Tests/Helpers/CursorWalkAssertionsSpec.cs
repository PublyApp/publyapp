using System.Net;
using System.Text;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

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
			new StubHandler(request => {
				queries.Add(request.RequestUri?.Query);
				tokens.Add(
					request.Headers.TryGetValues(
						TestConstants.SessionTokenHeader,
						out var values
					)
						? values.SingleOrDefault()
						: null
				);
				return CursorWalkAssertionsSpec._Page(pages.Dequeue());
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
			new StubHandler(request => {
				cursors.Add(request.Headers.GetValues("X-Cursor").Single());
				return CursorWalkAssertionsSpec._Page(pages.Dequeue());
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
		using var http = new HttpClient(
			new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError))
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

		await act.Should().ThrowAsync<Exception>();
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
		string[] visited = ["a", "a"];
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

	private sealed class StubHandler : HttpMessageHandler {
		private readonly Func<HttpRequestMessage, HttpResponseMessage> _Respond;

		public StubHandler(
			Func<HttpRequestMessage, HttpResponseMessage> respond
		) {
			this._Respond = respond;
		}

		protected override Task<HttpResponseMessage> SendAsync(
			HttpRequestMessage request, CancellationToken cancellationToken
		) {
			return Task.FromResult(this._Respond(request));
		}
	}

	private static HttpResponseMessage _Page(string body) {
		return new HttpResponseMessage(HttpStatusCode.OK) {
			Content = new StringContent(
				body,
				Encoding.UTF8,
				"application/json"
			),
		};
	}
}
