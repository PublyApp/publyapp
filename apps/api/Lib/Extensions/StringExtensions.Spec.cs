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
}
