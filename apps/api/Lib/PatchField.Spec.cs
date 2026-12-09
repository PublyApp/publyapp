using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>Pins how <see cref="PatchField{T}.ValueOrDefault"/> reads an absent or set field.</summary>
public sealed class PatchFieldSpec {
	[Fact]
	public void ItShouldReturnTheSubmittedValueWhenPresent() {
		PatchField<string?>.Set("x").ValueOrDefault.Should().Be("x");
	}

	[Fact]
	public void ItShouldReturnNullWhenPresentAsExplicitNull() {
		PatchField<string?>.Set(null).ValueOrDefault.Should().BeNull();
	}

	[Fact]
	public void ItShouldReturnTheDefaultWhenAbsent() {
		PatchField<string?>.Absent().ValueOrDefault.Should().BeNull();
		PatchField<int>.Absent().ValueOrDefault.Should().Be(0);
	}

	[Fact]
	public void ItShouldReturnTheValueOfAValueTypeField() {
		PatchField<int>.Set(7).ValueOrDefault.Should().Be(7);
	}
}
