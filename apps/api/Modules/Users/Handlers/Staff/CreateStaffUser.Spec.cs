using System.Globalization;
using System.Net;
using System.Text.Json;

using FluentAssertions;

using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.Users.Validation;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class CreateStaffUserSpec : IClassFixture<ApiFixture> {
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public CreateStaffUserSpec(ApiFixture fixture) {
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldReturnNotFoundWhenDirectStaffUserCreationIsRequested() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			CreateStaffUserSpec._GetCreateUrl()
		).WithSessionToken(staffToken);

		request.Content = JsonContent.Create(
			new {
				email = $"direct-staff-{Guid.NewGuid():N}@example.com",
				lastName = "Staff",
				firstName = "Direct",
				sendNotification = false,
			}
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	// The create route is not mapped (see UserEndpointsForStaff), so the body
	// validator is exercised directly; it is the only place the bounds live.
	[Theory]
	[InlineData("LastName", UserValidationRules.LastNameMaxLength)]
	[InlineData("FirstName", UserValidationRules.FirstNameMaxLength)]
	public void ItShouldReportMaxLengthCodeWhenNameExceedsLimit(string field, int limit) {
		var result = CreateStaffUserSpec._Validate(field, new string('a', limit + 1));

		var failure = result.Errors.Should().ContainSingle(e => e.PropertyName == field).Subject;
		var code = ValidationErrorCodes.From(failure);
		code.Code.Should().Be("max_length");
		code.Params["max"].Should().Be(limit.ToString(CultureInfo.InvariantCulture));
	}

	[Fact]
	public void ItShouldReportMaxLengthCodeWhenAvatarUrlExceedsLimit() {
		var url = "https://example.com/" + new string('a', UserValidationRules.AvatarUrlMaxLength);

		var result = CreateStaffUserSpec._Validate("AvatarUrl", url);

		var failure = result.Errors.Should().ContainSingle().Subject;
		ValidationErrorCodes.From(failure).Code.Should().Be("max_length");
	}

	[Theory]
	[InlineData("LastName", UserValidationRules.LastNameMaxLength)]
	[InlineData("FirstName", UserValidationRules.FirstNameMaxLength)]
	public void ItShouldAcceptNameExactlyAtTheLimit(string field, int limit) {
		CreateStaffUserSpec._Validate(field, new string('a', limit)).IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldAcceptAvatarUrlExactlyAtTheLimit() {
		var prefix = "https://example.com/";
		var url = prefix + new string('a', UserValidationRules.AvatarUrlMaxLength - prefix.Length);

		CreateStaffUserSpec._Validate("AvatarUrl", url).IsValid.Should().BeTrue();
	}

	private static FluentValidation.Results.ValidationResult _Validate(string field, string value) {
		var fields = new Dictionary<string, string> {
			["Email"] = "staff@example.com",
			["LastName"] = "Staff",
		};
		fields[field] = value;
		JsonElement? Read(string name) {
			return fields.TryGetValue(name, out var v)
				? JsonSerializer.SerializeToElement(v)
				: null;
		}
		return new CreateStaffUserBodyValidator().Validate(new CreateStaffUserBody {
			Email = JsonSerializer.SerializeToElement(fields["Email"]),
			LastName = JsonSerializer.SerializeToElement(fields["LastName"]),
			FirstName = Read("FirstName"),
			AvatarUrl = Read("AvatarUrl"),
		});
	}

	private static string _GetCreateUrl() {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Users.ForStaff.Root,
			Routes.Users.ForStaff.Create
		);
	}
}
