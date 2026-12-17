using System.Net;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// Shared GET-and-assert boilerplate for API specs.
/// </summary>
internal static class HttpClientExtensions {
	/// <summary>
	/// Sends an authenticated GET, asserts 200 OK and returns the deserialized, non-null body.
	/// </summary>
	public static async Task<T> GetOkAsync<T>(
		this HttpClient http,
		string url,
		string sessionToken,
		CancellationToken cancellationToken = default
	) where T : class {
		using var response = await http.SendWithSessionAsync(
			HttpMethod.Get,
			url,
			sessionToken,
			cancellationToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var body = await response.Content.ReadFromJsonAsync<T>(cancellationToken);
		Assert.NotNull(body);
		return body;
	}

	/// <summary>
	/// Resolves the id of the first listed item whose e-mail matches
	/// <paramref name="email"/>, case-insensitively.
	/// </summary>
	public static async Task<string> GetListedIdByEmailAsync<TItem>(
		this HttpClient http,
		string url,
		string sessionToken,
		string email,
		string notFoundMessage,
		Func<TItem, string> emailSelector,
		Func<TItem, string> idSelector,
		CancellationToken cancellationToken = default
	) {
		var result = await http.GetOkAsync<CursorPaginatedResult<TItem>>(
			url,
			sessionToken,
			cancellationToken
		);

		var item = result.Data.FirstOrDefault(candidate =>
			string.Equals(emailSelector(candidate), email, StringComparison.OrdinalIgnoreCase)
		);
		if (item is null) {
			throw new InvalidOperationException(notFoundMessage);
		}

		return idSelector(item);
	}

	/// <summary>
	/// Sends a request authenticated with <paramref name="sessionToken"/> and returns the response.
	/// </summary>
	public static async Task<HttpResponseMessage> SendWithSessionAsync(
		this HttpClient http,
		HttpMethod method,
		string url,
		string sessionToken,
		CancellationToken cancellationToken = default
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(sessionToken);
		return await http.SendAsync(request, cancellationToken);
	}
}
