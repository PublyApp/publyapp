using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Validation;

public sealed class QueryLanguageSpec {
	[Theory]
	[InlineData("fr", "fr")]
	[InlineData("FR", "fr")]
	[InlineData("en", "en")]
	[InlineData("de", null)]
	[InlineData("fr-FR", null)]
	[InlineData("", null)]
	[InlineData(null, null)]
	public void ItShouldParseASupportedLanguageOrNothing(string? value, string? expected) {
		QueryLanguage.Parse(value).Should().Be(expected);
	}

	[Theory]
	[InlineData(null, true)]
	[InlineData("", true)]
	[InlineData("fr", true)]
	[InlineData("EN", true)]
	[InlineData("de", false)]
	[InlineData(" ", false)]
	public void ItShouldAcceptOnlyAbsentOrSupported(string? value, bool expected) {
		QueryLanguage.BeSupportedOrAbsent(value).Should().Be(expected);
	}

	[Theory]
	[InlineData("FR", "fr")]
	[InlineData("", "en")]
	[InlineData(null, "en")]
	public void ItShouldResolveToEnglishWhenAbsent(string? value, string expected) {
		QueryLanguage.ResolveOrEnglish(value).Should().Be(expected);
	}

	[Fact]
	public void ItShouldThrowOnAnUnsupportedLanguage() {
		var act = () => QueryLanguage.ResolveOrEnglish("de");

		act.Should().Throw<ArgumentException>();
	}
}
