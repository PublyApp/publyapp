using System.Text.Json;

using FluentAssertions;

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
					: JsonDocument.Parse(json).RootElement,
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
	public void ItShouldAcceptAValidInvitation() {
		var result = BulkCreateStaffInvitationsBodyValidatorSpec._Validate(
			$"[{{\"email\":\"a@example.com\",\"roleIds\":[\"{BulkCreateStaffInvitationsBodyValidatorSpec._ValidRoleId}\"]}}]"
		);
		_ = result.IsValid.Should().BeTrue();
	}
}
