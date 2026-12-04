using System.Text.Json;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Extensions;

public sealed class JsonElementExtensionsSpec {
	// ==================== GetValueAsGuidOrNull (JsonElement) ====================

	[Fact]
	public void ItShouldReturnNullWhenUndefined() {
		var element = default(JsonElement);
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenJsonNull() {
		var element = JsonDocument.Parse("null").RootElement;
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnGuidWhenValid() {
		var guid = Guid.NewGuid();
		var element = JsonSerializer.SerializeToElement(guid.ToString());
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().Be(guid);
	}

	[Fact]
	public void ItShouldReturnEmptyGuidWhenEmptyGuidString() {
		var empty = Guid.Empty.ToString();
		var element = JsonSerializer.SerializeToElement(empty);
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().Be(Guid.Empty);
	}

	[Fact]
	public void ItShouldThrowWhenGarbageString() {
		var element = JsonSerializer.SerializeToElement("not-a-guid");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenEmptyString() {
		var element = JsonSerializer.SerializeToElement(string.Empty);
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenNumber() {
		var element = JsonDocument.Parse("42").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenObject() {
		var element = JsonDocument.Parse("{\"a\":1}").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenArray() {
		var element = JsonDocument.Parse("[1,2]").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenBoolean() {
		var element = JsonDocument.Parse("true").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	// ==================== GetValueAsGuidOrNull (JsonElement?) ====================

	[Fact]
	public void ItShouldReturnNullWhenWrapperNull() {
		JsonElement? element = null;
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenNullableUndefined() {
		JsonElement? element = default(JsonElement);
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenNullableJsonNull() {
		JsonElement? element = JsonDocument.Parse("null").RootElement;
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnGuidWhenNullableValid() {
		var guid = Guid.NewGuid();
		JsonElement? element = JsonSerializer.SerializeToElement(guid.ToString());
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().Be(guid);
	}

	[Fact]
	public void ItShouldReturnEmptyGuidWhenNullableEmptyGuidString() {
		JsonElement? element = JsonSerializer.SerializeToElement(Guid.Empty.ToString());
		var result = element.GetValueAsGuidOrNull();
		_ = result.Should().Be(Guid.Empty);
	}

	[Fact]
	public void ItShouldThrowWhenNullableGarbageString() {
		JsonElement? element = JsonSerializer.SerializeToElement("not-a-guid");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenNullableNumber() {
		JsonElement? element = JsonDocument.Parse("42").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenNullableObject() {
		JsonElement? element = JsonDocument.Parse("{\"a\":1}").RootElement;
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	// ==================== GetStringPropertyOrNull ====================

	[Fact]
	public void ItShouldReturnTheStringPropertyWhenPresent() {
		var payload = JsonDocument.Parse("{\"id\":\"abc\",\"n\":1}").RootElement;
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().Be("abc");
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsAbsent() {
		var payload = JsonDocument.Parse("{\"id\":\"abc\"}").RootElement;
		var result = payload.GetStringPropertyOrNull("url");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsNotAString() {
		var payload = JsonDocument.Parse("{\"id\":42}").RootElement;
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsBlank() {
		var payload = JsonDocument.Parse("{\"id\":\"   \"}").RootElement;
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePayloadIsNotAnObject() {
		var payload = JsonDocument.Parse("[\"id\"]").RootElement;
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().BeNull();
	}

	// ==================== ToPatchString ====================

	[Fact]
	public void ItShouldReturnAbsentPatchStringWhenUndefined() {
		var element = default(JsonElement);
		var result = element.ToPatchString("FirstName");
		_ = result.IsPresent.Should().BeFalse();
	}

	[Fact]
	public void ItShouldReturnPresentNullPatchStringWhenJsonNull() {
		var element = JsonDocument.Parse("null").RootElement;
		var result = element.ToPatchString("FirstName");
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnPresentNullPatchStringWhenJsonNullAndTrim() {
		var element = JsonDocument.Parse("null").RootElement;
		var result = element.ToPatchString("Field", trim: true);
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().BeNull();
	}

	[Fact]
	public void ItShouldPreserveWhitespaceWhenNotTrimming() {
		var element = JsonSerializer.SerializeToElement("  Jane  ");
		var result = element.ToPatchString("FirstName");
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().Be("  Jane  ");
	}

	[Fact]
	public void ItShouldPreserveEmptyStringWhenNotTrimming() {
		var element = JsonSerializer.SerializeToElement(string.Empty);
		var result = element.ToPatchString("FirstName");
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().Be(string.Empty);
	}

	[Fact]
	public void ItShouldTrimWhenTrimming() {
		var element = JsonSerializer.SerializeToElement("  Jane  ");
		var result = element.ToPatchString("Field", trim: true);
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().Be("Jane");
	}

	[Fact]
	public void ItShouldMapEmptyStringToNullWhenTrimming() {
		var element = JsonSerializer.SerializeToElement(string.Empty);
		var result = element.ToPatchString("Field", trim: true);
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().BeNull();
	}

	[Fact]
	public void ItShouldMapWhitespaceOnlyToNullWhenTrimming() {
		var element = JsonSerializer.SerializeToElement(" \t\n ");
		var result = element.ToPatchString("Field", trim: true);
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().BeNull();
	}

	[Theory]
	[InlineData("{}")]
	[InlineData("[]")]
	[InlineData("42")]
	[InlineData("true")]
	[InlineData("false")]
	public void ItShouldThrowWhenTheValueIsNotAStringOrNull(string json) {
		var element = JsonDocument.Parse(json).RootElement;
		Action act = () => { _ = element.ToPatchString("FirstName"); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("FirstName must be a string, null, or omitted");
	}

	[Fact]
	public void ItShouldNameTheFieldInTheTrimmedVariantMessage() {
		var element = JsonDocument.Parse("42").RootElement;
		Action act = () => { _ = element.ToPatchString("Field", trim: true); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("Field must be a string, null, or omitted");
	}
}
