using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http;

using PublyApp.Api.Localization;

using Xunit;

namespace PublyApp.Api.Lib.ProblemResults;

/// <summary>
/// The ten status-coded results share one write path and one factory body. These
/// tests execute every variant through it: the nine status-only factories, the
/// structured extensions of the 413, and the 422 carrying field errors.
/// </summary>
public sealed class AppProblemHttpResultSpec {
	private const string _TraceId = "trace-42";
	private const string _Path = "/test/problems";
	private const string _Detail = "Something failed";
	private const string _TranslationKey = "test.key";

	[Theory]
	[InlineData(StatusCodes.Status400BadRequest, "Bad Request")]
	[InlineData(StatusCodes.Status401Unauthorized, "Unauthorized")]
	[InlineData(StatusCodes.Status403Forbidden, "Forbidden")]
	[InlineData(StatusCodes.Status404NotFound, "Not Found")]
	[InlineData(StatusCodes.Status409Conflict, "Conflict")]
	[InlineData(StatusCodes.Status413PayloadTooLarge, "Payload Too Large")]
	[InlineData(StatusCodes.Status429TooManyRequests, "Too Many Requests")]
	[InlineData(StatusCodes.Status500InternalServerError, "Internal Server Error")]
	[InlineData(StatusCodes.Status503ServiceUnavailable, "Provider Unavailable")]
	public async Task ItShouldWriteEachStatusCodedFactoryWithItsOwnStatusAndDefaultTitle(
		int statusCode,
		string expectedTitle
	) {
		var result = AppProblemHttpResultSpec._CreateFactory(statusCode);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		context.Response.StatusCode.Should().Be(statusCode);
		context.Response.ContentType.Should().Be("application/problem+json");
		body.RootElement.GetProperty("status").GetInt32().Should().Be(statusCode);
		body.RootElement.GetProperty("title").GetString().Should().Be(expectedTitle);
		body.RootElement.GetProperty("detail").GetString().Should().Be(AppProblemHttpResultSpec._Detail);
		body.RootElement.GetProperty("translationKey").GetString().Should().Be(AppProblemHttpResultSpec._TranslationKey);
		body.RootElement.GetProperty("type").GetString()
			.Should().Be($"https://httpstatuses.com/{statusCode}");
		body.RootElement.GetProperty("instance").GetString().Should().Be(AppProblemHttpResultSpec._Path);
		body.RootElement.GetProperty("traceId").GetString().Should().Be(AppProblemHttpResultSpec._TraceId);
	}

	[Fact]
	public void ItShouldCopyEveryExtensionAndIgnoreANullMap() {
		var problem = AppProblemDetails.Create(
			StatusCodes.Status400BadRequest,
			"Bad request",
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey)
		);

		AppProblemDetails.WithExtensions(problem, null).Should().BeSameAs(problem);
		problem.Extensions.Should().BeEmpty();

		AppProblemDetails.WithExtensions(
			problem,
			new Dictionary<string, object?> { ["a"] = 1, ["b"] = null }
		).Should().BeSameAs(problem);
		problem.Extensions.Should().Contain("a", 1).And.ContainKey("b");
	}

	[Fact]
	public async Task ItShouldApplyStructuredExtensionsOnPayloadTooLarge() {
		var result = TypedProblems.PayloadTooLarge(
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey),
			extensions: new Dictionary<string, object?> { ["maxBytes"] = 1024L }
		);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		context.Response.StatusCode.Should().Be(StatusCodes.Status413PayloadTooLarge);
		body.RootElement.GetProperty("maxBytes").GetInt64().Should().Be(1024L);
		body.RootElement.GetProperty("traceId").GetString().Should().Be(AppProblemHttpResultSpec._TraceId);
	}

	[Fact]
	public async Task ItShouldAddNoExtensionKeyWhenPayloadTooLargeExtensionsAreNull() {
		var result = TypedProblems.PayloadTooLarge(
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey)
		);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		body.RootElement.TryGetProperty("maxBytes", out _).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldWriteTheValidationProblemWithErrorsAndExtensions() {
		var result = TypedProblems.ValidationProblem(
			"Request body validation failed",
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey),
			new Dictionary<string, string[]> { ["Title"] = ["Title is required"] },
			new Dictionary<string, object?> { ["maxLength"] = 120 }
		);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		context.Response.StatusCode.Should().Be(StatusCodes.Status422UnprocessableEntity);
		body.RootElement.GetProperty("title").GetString().Should().Be("Validation Failed");
		body.RootElement.GetProperty("errors").GetProperty("Title")[0].GetString()
			.Should().Be("Title is required");
		body.RootElement.GetProperty("maxLength").GetInt32().Should().Be(120);
	}

	[Fact]
	public async Task ItShouldWriteTheValidationProblemWithoutExtensionsWhenNull() {
		var result = TypedProblems.ValidationProblem(
			"Request body validation failed",
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey),
			new Dictionary<string, string[]> { ["Title"] = ["Title is required"] }
		);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		body.RootElement.GetProperty("errors").GetProperty("Title")[0].GetString()
			.Should().Be("Title is required");
		body.RootElement.TryGetProperty("maxLength", out _).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldPreserveACallerSuppliedInstance() {
		var details = AppProblemDetails.Create(
			StatusCodes.Status404NotFound,
			"Not Found",
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey),
			instance: "/explicit/instance"
		);
		var result = new AppNotFoundHttpResult(details);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		body.RootElement.GetProperty("instance").GetString().Should().Be("/explicit/instance");
		body.RootElement.GetProperty("traceId").GetString().Should().Be(AppProblemHttpResultSpec._TraceId);
	}

	[Fact]
	public async Task ItShouldReplaceAStaleTraceIdWithTheCurrentIdentifier() {
		var details = AppProblemDetails.Create(
			StatusCodes.Status409Conflict,
			"Conflict",
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey)
		);
		details.Extensions["traceId"] = "stale-trace";
		var result = new AppConflictHttpResult(details);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		body.RootElement.GetProperty("traceId").GetString().Should().Be(AppProblemHttpResultSpec._TraceId);
	}

	[Fact]
	public async Task ItShouldWriteTheStatusCodeSuppliedToTheSharedBase() {
		var details = AppProblemDetails.Create(
			StatusCodes.Status418ImATeapot,
			"I'm a Teapot",
			AppProblemHttpResultSpec._Detail,
			new TranslationKey(AppProblemHttpResultSpec._TranslationKey)
		);
		var result = new TestProblemHttpResult(details, StatusCodes.Status418ImATeapot);
		var context = AppProblemHttpResultSpec._CreateContext();

		using var body = await AppProblemHttpResultSpec._ExecuteAsync(context, result);

		context.Response.StatusCode.Should().Be(StatusCodes.Status418ImATeapot);
		body.RootElement.GetProperty("status").GetInt32()
			.Should().Be(StatusCodes.Status418ImATeapot);
	}

	private static AppProblemHttpResult _CreateFactory(int statusCode) {
		var translationKey = new TranslationKey(AppProblemHttpResultSpec._TranslationKey);

		return statusCode switch {
			StatusCodes.Status400BadRequest => TypedProblems.BadRequest(AppProblemHttpResultSpec._Detail, translationKey),
			StatusCodes.Status401Unauthorized => TypedProblems.Unauthorized(
				AppProblemHttpResultSpec._Detail,
				translationKey
			),
			StatusCodes.Status403Forbidden => TypedProblems.Forbidden(AppProblemHttpResultSpec._Detail, translationKey),
			StatusCodes.Status404NotFound => TypedProblems.NotFound(AppProblemHttpResultSpec._Detail, translationKey),
			StatusCodes.Status409Conflict => TypedProblems.Conflict(AppProblemHttpResultSpec._Detail, translationKey),
			StatusCodes.Status413PayloadTooLarge => TypedProblems.PayloadTooLarge(
				AppProblemHttpResultSpec._Detail,
				translationKey
			),
			StatusCodes.Status429TooManyRequests => TypedProblems.TooManyRequests(
				AppProblemHttpResultSpec._Detail,
				translationKey
			),
			StatusCodes.Status500InternalServerError => TypedProblems.InternalServerError(
				AppProblemHttpResultSpec._Detail,
				translationKey
			),
			StatusCodes.Status503ServiceUnavailable => TypedProblems.ProviderUnavailable(
				AppProblemHttpResultSpec._Detail,
				translationKey
			),
			_ => throw new ArgumentOutOfRangeException(nameof(statusCode)),
		};
	}

	private static DefaultHttpContext _CreateContext() {
		var context = new DefaultHttpContext();
		context.Request.Path = AppProblemHttpResultSpec._Path;
		context.TraceIdentifier = AppProblemHttpResultSpec._TraceId;
		context.Response.Body = new MemoryStream();
		return context;
	}

	private static async Task<JsonDocument> _ExecuteAsync(HttpContext context, IResult result) {
		await result.ExecuteAsync(context);
		context.Response.Body.Position = 0;
		return await JsonDocument.ParseAsync(context.Response.Body);
	}

	private sealed class TestProblemHttpResult : AppProblemHttpResult {
		public TestProblemHttpResult(AppProblemDetails problemDetails, int statusCode)
			: base(problemDetails, statusCode) {
		}
	}
}
