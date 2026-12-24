using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

/// <summary>
/// Characterization of the bulk staff-invitation validator: every message and
/// property path it puts in the 422 is pinned here.
/// </summary>
public sealed class BulkCreateStaffInvitationsBodyValidatorSpec {
	private static readonly string _ValidRoleId = Guid.NewGuid().ToString();

	private static FluentValidation.Results.ValidationResult _Validate(string? json) {
		return new BulkCreateStaffInvitationsBodyValidator().Validate(
			new BulkCreateStaffInvitationsBody {
				Invitations = json is null
					? default
					: JsonElement.Parse(json),
			}
		);
	}

	private static void _ShouldFailWith(
		FluentValidation.Results.ValidationResult result,
		string propertyName,
		string message
	) {
		_ = result.Errors.Should().ContainSingle();
		_ = result.Errors[0].PropertyName.Should().Be(propertyName);
		_ = result.Errors[0].ErrorMessage.Should().Be(message);
	}

	[Fact]
	public void ItShouldRequireTheInvitationsArray() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(null);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"Invitations",
			"Invitations is required"
		);
	}

	[Fact]
	public void ItShouldRejectANonArrayInvitationsValue() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate("42");
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"Invitations",
			"Invitations must be an array"
		);
	}

	[Fact]
	public void ItShouldRejectAnEmptyInvitationsArray() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate("[]");
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"Invitations",
			"Invitations array cannot be empty"
		);
	}

	[Fact]
	public void ItShouldRejectANonObjectInvitation() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate("[42]");
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0]",
			"Invitation at index 0 must be an object"
		);
	}

	[Fact]
	public void ItShouldRequireTheEmail() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].email",
			"Email is required"
		);
	}

	[Fact]
	public void ItShouldRejectANonStringEmail() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":42,\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].email",
			"Email must be a string"
		);
	}

	[Fact]
	public void ItShouldRejectABlankEmailAsRequired() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"   \",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].email",
			"Email is required"
		);
	}

	[Fact]
	public void ItShouldRejectAMalformedEmail() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"nope\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].email",
			"Invalid email format"
		);
	}

	[Fact]
	public void ItShouldRequireTheRoleIds() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			"[{\"email\":\"a@example.com\"}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].roleIds",
			"RoleIds is required"
		);
	}

	[Fact]
	public void ItShouldRejectANonArrayRoleIdsValue() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			"[{\"email\":\"a@example.com\",\"roleIds\":42}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].roleIds",
			"RoleIds must be an array"
		);
	}

	[Fact]
	public void ItShouldRequireAtLeastOneRoleId() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			"[{\"email\":\"a@example.com\",\"roleIds\":[]}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].roleIds",
			"At least one role ID is required"
		);
	}

	[Fact]
	public void ItShouldRejectANonStringRoleId() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			"[{\"email\":\"a@example.com\",\"roleIds\":[42]}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].roleIds[0]",
			"RoleId must be a string"
		);
	}

	[Fact]
	public void ItShouldRejectANonGuidRoleId() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			"[{\"email\":\"a@example.com\",\"roleIds\":[\"nope\"]}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"invitations[0].roleIds[0]",
			"RoleId must be a valid GUID"
		);
	}

	[Fact]
	public void ItShouldReportDuplicateEmailsCaseInsensitively() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"A@Example.com\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}},"
			+ $"{{\"email\":\"a@example.com\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"Invitations",
			"Duplicate email(s) found: A@Example.com"
		);
	}

	[Fact]
	public void ItShouldReportDuplicateEmailsWhenOneHasSpacesAround() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"a@example.com\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}},"
			+ $"{{\"email\":\" a@example.com \",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		BulkCreateStaffInvitationsBodyValidatorSpec._ShouldFailWith(
			result,
			"Invitations",
			"Duplicate email(s) found: a@example.com"
		);
	}

	[Fact]
	public void ItShouldAcceptAValidInvitation() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"a@example.com\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		_ = result.IsValid.Should().BeTrue();
	}
}

public sealed class BulkCreateStaffInvitationsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public BulkCreateStaffInvitationsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldRefuseAnInviteeWhenTheRoleCountExceedsTheCap() {
		var email = BulkCreateStaffInvitationsSpec._NewEmail();
		var roleIds = await this._CreateRolesAsync(AppEnvironment.Instance.MAX_ROLES_PER_USER + 1);

		using var response = await this._InviteAsync(email, roleIds);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.TooManyRolesForInvitee.Value);
		problem.Errors.Should().ContainKey(email);
		(await this._CountInvitationsAsync(email)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldInviteWhenTheRoleCountIsAtTheCapAndCountARepeatedRoleOnce() {
		var email = BulkCreateStaffInvitationsSpec._NewEmail();
		var roleIds = await this._CreateRolesAsync(AppEnvironment.Instance.MAX_ROLES_PER_USER);

		using var response = await this._InviteAsync(email, [.. roleIds, roleIds[0]]);

		response.StatusCode.Should().Be(HttpStatusCode.Created);
		(await this._CountInvitationsAsync(email)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldFindThePendingInvitationWhenTheAddressHasSpacesAroundAndAnotherCase() {
		var email = BulkCreateStaffInvitationsSpec._NewEmail();
		var roleIds = await this._CreateRolesAsync(1);
		using var first = await this._InviteAsync(email, roleIds);
		first.StatusCode.Should().Be(HttpStatusCode.Created);

		using var second = await this._InviteAsync($"  {email.ToUpperInvariant()} ", roleIds);

		second.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await second.ShouldBeValidationProblemAsync(ResponseKeys.PendingInvitationExists.Value);
		(await this._CountInvitationsAsync(email)).Should().Be(1);
	}

	private static string _NewEmail() {
		return $"staff-bulk-{Guid.NewGuid():N}@example.com";
	}

	private async Task<List<Guid>> _CreateRolesAsync(int count) {
		var roleIds = new List<Guid>();
		for (var i = 0; i < count; i++) {
			roleIds.Add(await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, $"staff-bulk-{Guid.NewGuid():N}"));
		}
		return roleIds;
	}

	private async Task<HttpResponseMessage> _InviteAsync(string email, List<Guid> roleIds) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(Routes.Staff.Root, Routes.Invitations.ForStaff.Root, Routes.Invitations.ForStaff.BulkCreate)
		).WithSessionToken(token);
		request.Content = JsonContent.Create(new { invitations = new[] { new { email, roleIds } } });
		return await this._Http.SendAsync(request);
	}

	private async Task<int> _CountInvitationsAsync(string email) {
		await using var db = this._Fixture.OpenDb();
		// Trimmed on purpose: an address stored with spaces must count as a duplicate.
		return await db.Context.Invitation.CountAsync(invitation => invitation.Email.Trim() == email);
	}
}
