using FluentAssertions;

using Xunit;


namespace PublyApp.Api.Lib.Extensions;

public sealed class StringExtensionsSpec {
	[Fact]
	public void ItShouldReturnNullWhenValueIsNull() {
		string? value = null;
		var result = value.ToTrimmedOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenValueIsEmpty() {
		var result = string.Empty.ToTrimmedOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenValueIsWhitespaceOnly() {
		var result = " \t\r\n ".ToTrimmedOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldTrimSurroundingWhitespace() {
		var result = "  Jane  ".ToTrimmedOrNull();
		_ = result.Should().Be("Jane");
	}

	[Fact]
	public void ItShouldLeaveAnAlreadyTrimmedValueUnchanged() {
		var result = "Jane".ToTrimmedOrNull();
		_ = result.Should().Be("Jane");
	}

	[Fact]
	public void ItShouldPreserveInternalWhitespace() {
		var result = "  Jane   Doe  ".ToTrimmedOrNull();
		_ = result.Should().Be("Jane   Doe");
	}

	[Fact]
	public void ItShouldAcceptAPlainEmailAddress() {
		_ = "jane@example.com".IsValidEmailAddress().Should().BeTrue();
	}

	[Theory]
	[InlineData("  jane@example.com ")]
	[InlineData("Jane@Example.COM")]
	[InlineData("jane.doe+news@mail.example.com")]
	public void ItShouldAcceptABareAddressWithSpacesAroundOrAnotherCase(string value) {
		_ = value.IsValidEmailAddress().Should().BeTrue();
	}

	[Theory]
	[InlineData("Jane Doe <jane@example.com>")]
	[InlineData("\"Jane Doe\" <jane@example.com>")]
	[InlineData("<jane@example.com>")]
	public void ItShouldRejectADisplayNameForm(string value) {
		_ = value.IsValidEmailAddress().Should().BeFalse();
	}

	[Fact]
	public void ItShouldAcceptAnAddressOfExactlyTheLimitAndRejectOneLonger() {
		var local = new string('a', StringExtensions.MaxEmailAddressLength - "@example.com".Length);
		_ = $"{local}@example.com".IsStorableEmailAddress().Should().BeTrue();
		_ = $"{local}b@example.com".IsStorableEmailAddress().Should().BeFalse();
		// A lookup never refuses an address the database may already hold.
		_ = $"{local}b@example.com".IsValidEmailAddress().Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectNull() {
		string? value = null;
		_ = value.IsValidEmailAddress().Should().BeFalse();
	}

	[Theory]
	[InlineData("")]
	[InlineData(" ")]
	[InlineData("\t\r\n")]
	public void ItShouldRejectBlankValues(string value) {
		_ = value.IsValidEmailAddress().Should().BeFalse();
	}

	[Theory]
	[InlineData("jane")]
	[InlineData("jane@")]
	[InlineData("@example.com")]
	public void ItShouldRejectMalformedAddresses(string value) {
		_ = value.IsValidEmailAddress().Should().BeFalse();
	}
}
