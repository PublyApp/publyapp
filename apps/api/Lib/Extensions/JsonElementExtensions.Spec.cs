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
		var element = JsonElement.Parse("null");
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
		var element = JsonElement.Parse("42");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenObject() {
		var element = JsonElement.Parse("{\"a\":1}");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenArray() {
		var element = JsonElement.Parse("[1,2]");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenBoolean() {
		var element = JsonElement.Parse("true");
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
		JsonElement? element = JsonElement.Parse("null");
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
		JsonElement? element = JsonElement.Parse("42");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenNullableObject() {
		JsonElement? element = JsonElement.Parse("{\"a\":1}");
		Action act = () => { _ = element.GetValueAsGuidOrNull(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	// ==================== GetStringPropertyOrNull ====================

	[Fact]
	public void ItShouldReturnTheStringPropertyWhenPresent() {
		var payload = JsonElement.Parse("{\"id\":\"abc\",\"n\":1}");
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().Be("abc");
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsAbsent() {
		var payload = JsonElement.Parse("{\"id\":\"abc\"}");
		var result = payload.GetStringPropertyOrNull("url");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsNotAString() {
		var payload = JsonElement.Parse("{\"id\":42}");
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePropertyIsBlank() {
		var payload = JsonElement.Parse("{\"id\":\"   \"}");
		var result = payload.GetStringPropertyOrNull("id");
		_ = result.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnNullWhenThePayloadIsNotAnObject() {
		var payload = JsonElement.Parse("[\"id\"]");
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
		var element = JsonElement.Parse("null");
		var result = element.ToPatchString("FirstName");
		_ = result.IsPresent.Should().BeTrue();
		_ = result.Value.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnPresentNullPatchStringWhenJsonNullAndTrim() {
		var element = JsonElement.Parse("null");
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
		var element = JsonElement.Parse(json);
		Action act = () => { _ = element.ToPatchString("FirstName"); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("FirstName must be a string, null, or omitted");
	}

	[Fact]
	public void ItShouldNameTheFieldInTheTrimmedVariantMessage() {
		var element = JsonElement.Parse("42");
		Action act = () => { _ = element.ToPatchString("Field", trim: true); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("Field must be a string, null, or omitted");
	}

	// ==================== ToGuidArray ====================

	[Fact]
	public void ItShouldReadAGuidArrayInOrder() {
		var first = Guid.NewGuid();
		var second = Guid.NewGuid();
		var element = JsonSerializer.SerializeToElement(
			new[] { first.ToString(), second.ToString() }
		);
		var result = element.ToGuidArray();
		_ = result.Should().Equal(first, second);
	}

	[Fact]
	public void ItShouldReturnAnEmptyListForAnEmptyGuidArray() {
		var element = JsonElement.Parse("[]");
		var result = element.ToGuidArray();
		_ = result.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldThrowWhenToGuidArrayReceivesNoArray() {
		var element = default(JsonElement);
		Action act = () => { _ = element.ToGuidArray(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenAGuidArrayItemIsNotAString() {
		var element = JsonElement.Parse("[42]");
		Action act = () => { _ = element.ToGuidArray(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenAGuidArrayItemIsNotAGuid() {
		var element = JsonElement.Parse("[\"not-a-guid\"]");
		Action act = () => { _ = element.ToGuidArray(); };
		_ = act.Should().Throw<FormatException>();
	}

	// ==================== ToGuidArrayOrEmpty ====================

	[Fact]
	public void ItShouldReturnAnEmptyListForAnOmittedArgument() {
		var element = default(JsonElement);
		var result = element.ToGuidArrayOrEmpty();
		_ = result.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldReturnAnEmptyListForJsonNull() {
		var element = JsonElement.Parse("null");
		var result = element.ToGuidArrayOrEmpty();
		_ = result.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldReadTheArrayWhenPresent() {
		var id = Guid.NewGuid();
		var element = JsonSerializer.SerializeToElement(new[] { id.ToString() });
		var result = element.ToGuidArrayOrEmpty();
		_ = result.Should().Equal(id);
	}

	[Fact]
	public void ItShouldThrowWhenTheOptionalValueIsNotAnArray() {
		var element = JsonElement.Parse("{}");
		Action act = () => { _ = element.ToGuidArrayOrEmpty(); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	// ==================== ToValidatedGuidArray ====================

	[Fact]
	public void ItShouldParseAValidatedGuidArray() {
		var id = Guid.NewGuid();
		var element = JsonSerializer.SerializeToElement(new[] { id.ToString() });
		var result = element.ToValidatedGuidArray("RoleIds", "RoleId");
		_ = result.Should().Equal(id);
	}

	[Fact]
	public void ItShouldKeepTheFieldNameInTheNotAnArrayMessage() {
		var element = default(JsonElement);
		Action act = () => { _ = element.ToValidatedGuidArray("RoleIds", "RoleId"); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("RoleIds must be an array");
	}

	[Fact]
	public void ItShouldKeepTheItemNameInTheNullItemMessage() {
		var element = JsonElement.Parse("[null]");
		Action act = () => { _ = element.ToValidatedGuidArray("RoleIds", "RoleId"); };
		_ = act.Should()
			.Throw<InvalidOperationException>()
			.WithMessage("RoleId is null after validation");
	}

	[Fact]
	public void ItShouldThrowWhenAValidatedGuidArrayItemIsNotAString() {
		var element = JsonElement.Parse("[42]");
		Action act = () => { _ = element.ToValidatedGuidArray("RoleIds", "RoleId"); };
		_ = act.Should().Throw<InvalidOperationException>();
	}

	[Fact]
	public void ItShouldThrowWhenAValidatedGuidArrayItemIsNotAGuid() {
		var element = JsonElement.Parse("[\"not-a-guid\"]");
		Action act = () => { _ = element.ToValidatedGuidArray("RoleIds", "RoleId"); };
		_ = act.Should().Throw<FormatException>();
	}

	// ==================== TryGetGuidArray ====================

	[Fact]
	public void ItShouldReadATryGuidArrayInOrder() {
		var first = Guid.NewGuid();
		var second = Guid.NewGuid();
		var element = JsonSerializer.SerializeToElement(
			new[] { first.ToString(), second.ToString() }
		);
		var ok = element.TryGetGuidArray(out var ids, out var invalidValues);
		_ = ok.Should().BeTrue();
		_ = ids.Should().Equal(first, second);
		_ = invalidValues.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldReportANonArrayAsInvalid() {
		var element = JsonElement.Parse("{}");
		var ok = element.TryGetGuidArray(out var ids, out var invalidValues);
		_ = ok.Should().BeFalse();
		_ = ids.Should().BeEmpty();
		_ = invalidValues.Should().ContainSingle().Which.Should().Be("{}");
	}

	[Fact]
	public void ItShouldReportEveryMalformedItemWithoutThrowing() {
		var element = JsonElement.Parse("[\"not-a-guid\",42]");
		var ok = element.TryGetGuidArray(out var ids, out var invalidValues);
		_ = ok.Should().BeFalse();
		_ = ids.Should().BeEmpty();
		_ = invalidValues.Should().Equal("not-a-guid", "42");
	}

	[Fact]
	public void ItShouldKeepTheValidItemsBesideTheMalformedOnes() {
		var id = Guid.NewGuid();
		var element = JsonElement.Parse($"[42,\"{id}\"]");
		var ok = element.TryGetGuidArray(out var ids, out var invalidValues);
		_ = ok.Should().BeFalse();
		_ = ids.Should().Equal(id);
		_ = invalidValues.Should().ContainSingle().Which.Should().Be("42");
	}
}
