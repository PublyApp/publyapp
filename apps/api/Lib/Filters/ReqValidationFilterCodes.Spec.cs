using System.Globalization;
using System.Text.Json;

using FluentAssertions;

using FluentValidation;

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib.Validation;

using Xunit;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// The 422 body of both validation filters carries, next to the English `errors`,
/// a stable code and its parameters per field error (`errorCodes`).
/// </summary>
public sealed class ReqValidationFilterCodesSpec {
	static ReqValidationFilterCodesSpec() {
		AppEnvironment.Initialize();
	}

	private sealed class SignupBody {
		public string Name { get; set; } = string.Empty;
		public string Nickname { get; set; } = string.Empty;
		public string Email { get; set; } = string.Empty;
		public string Slug { get; set; } = string.Empty;
		public JsonElement Password { get; set; }
	}

	private sealed class SignupBodyValidator : AbstractValidator<SignupBody> {
		public SignupBodyValidator() {
			this.RuleFor(x => x.Name).NotEmpty();
			this.RuleFor(x => x.Nickname).MaximumLength(5);
			this.RuleFor(x => x.Email).EmailAddress();
			this.RuleFor(x => x.Slug).Must(_ => false).WithMessage("Slug is not allowed");
			this.RuleFor(x => x.Password).MustBeRequiredPassword();
		}
	}

	private sealed class SearchQuery {
		[FromQuery(Name = "q")]
		public string Text { get; set; } = string.Empty;
	}

	private sealed class SearchQueryValidator : AbstractValidator<SearchQuery> {
		public SearchQueryValidator() {
			this.RuleFor(x => x.Text).MinimumLength(3);
		}
	}

	private sealed class Context : EndpointFilterInvocationContext {
		public Context(object argument) {
			this.HttpContext = new DefaultHttpContext();
			this.Arguments = [argument];
		}

		public override HttpContext HttpContext { get; }

		public override IList<object?> Arguments { get; }

		public override T GetArgument<T>(int index) {
			return this.Arguments[index] is T value
				? value
				: throw new InvalidOperationException("Argument is not the requested type");
		}
	}

	private static async Task<JsonElement> _WireBodyAsync(object? result) {
		var http = new DefaultHttpContext();
		http.Response.Body = new MemoryStream();
		if (result is not IResult problem) {
			throw new InvalidOperationException("Expected a problem result");
		}
		await problem.ExecuteAsync(http);
		http.Response.Body.Position = 0;
		return (await JsonDocument.ParseAsync(http.Response.Body)).RootElement.Clone();
	}

	private static string[] _Codes(JsonElement body, string field) {
		return body.GetProperty("errorCodes").GetProperty(field).EnumerateArray()
			.Select(entry => entry.GetProperty("code").GetString() ?? string.Empty)
			.ToArray();
	}

	[Fact]
	public async Task ItShouldEmitCodesAndParamsForBuiltInRulesOnTheBody() {
		var body = new SignupBody {
			Nickname = "far too long",
			Email = "not-an-email",
			Slug = "x",
			Password = JsonSerializer.SerializeToElement("short")
		};
		var filter = new ReqBodyValidationFilter<SignupBody>(new SignupBodyValidator());

		var result = await filter.InvokeAsync(
			new Context(body),
			_ => ValueTask.FromResult<object?>("next")
		);
		var wire = await ReqValidationFilterCodesSpec._WireBodyAsync(result);

		ReqValidationFilterCodesSpec._Codes(wire, "Name").Should().Equal("required");
		ReqValidationFilterCodesSpec._Codes(wire, "Email").Should().Equal("email");
		ReqValidationFilterCodesSpec._Codes(wire, "Slug").Should().Equal("invalid");
		var nickname = wire.GetProperty("errorCodes").GetProperty("Nickname")[0];
		nickname.GetProperty("code").GetString().Should().Be("max_length");
		nickname.GetProperty("params").GetProperty("max").GetString().Should().Be("5");
	}

	[Fact]
	public async Task ItShouldEmitTheMinimumLengthOfTheSharedPasswordRule() {
		var body = new SignupBody { Password = JsonSerializer.SerializeToElement("short") };
		var filter = new ReqBodyValidationFilter<SignupBody>(new SignupBodyValidator());

		var wire = await ReqValidationFilterCodesSpec._WireBodyAsync(
			await filter.InvokeAsync(new Context(body), _ => ValueTask.FromResult<object?>("next"))
		);

		var password = wire.GetProperty("errorCodes").GetProperty("Password")[0];
		password.GetProperty("code").GetString().Should().Be("min_length");
		password.GetProperty("params").GetProperty("min").GetString()
			.Should().Be(AppEnvironment.Instance.PASSWORD_MIN_LENGTH.ToString(CultureInfo.InvariantCulture));
		wire.GetProperty("errors").GetProperty("Password")[0].GetString()
			.Should().Contain("at least");
	}

	[Fact]
	public async Task ItShouldKeepEveryMessageAlignedWithItsCode() {
		var body = new SignupBody { Password = JsonSerializer.SerializeToElement("short") };
		var filter = new ReqBodyValidationFilter<SignupBody>(new SignupBodyValidator());

		var wire = await ReqValidationFilterCodesSpec._WireBodyAsync(
			await filter.InvokeAsync(new Context(body), _ => ValueTask.FromResult<object?>("next"))
		);

		foreach (var field in wire.GetProperty("errors").EnumerateObject()) {
			wire.GetProperty("errorCodes").GetProperty(field.Name).GetArrayLength()
				.Should().Be(field.Value.GetArrayLength());
		}
	}

	[Fact]
	public async Task ItShouldEmitCodesUnderTheWireNameOnTheQuery() {
		var filter = new ReqQueryValidationFilter<SearchQuery>(new SearchQueryValidator());

		var wire = await ReqValidationFilterCodesSpec._WireBodyAsync(
			await filter.InvokeAsync(
				new Context(new SearchQuery { Text = "ab" }),
				_ => ValueTask.FromResult<object?>("next")
			)
		);

		var text = wire.GetProperty("errorCodes").GetProperty("q")[0];
		text.GetProperty("code").GetString().Should().Be("min_length");
		text.GetProperty("params").GetProperty("min").GetString().Should().Be("3");
	}
}
