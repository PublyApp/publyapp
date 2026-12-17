using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>
/// Pins the shared boolean spelling contract used by the runtime settings, the command
/// opt-ins and the test-only provider switches: <c>1</c>/<c>0</c> and
/// <c>true</c>/<c>false</c> (case-insensitive, padded) parse; everything else does not,
/// so each caller's fallback policy sees one consistent answer.
/// </summary>
public sealed class EnvironmentBoolSpec {
	[Theory]
	[InlineData("1", true)]
	[InlineData(" 1 ", true)]
	[InlineData("true", true)]
	[InlineData("TRUE", true)]
	[InlineData("\ttrue\n", true)]
	[InlineData("0", false)]
	[InlineData("false", false)]
	[InlineData("FALSE", false)]
	[InlineData(" false ", false)]
	public void ItShouldParseTheAcceptedSpellings(string rawValue, bool expected) {
		var parsed = EnvironmentBool.TryParse(rawValue, out var value);

		parsed.Should().BeTrue($"'{rawValue}' is a documented boolean spelling");
		value.Should().Be(expected);
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("yes")]
	[InlineData("on")]
	[InlineData("true-ish")]
	public void ItShouldRejectEveryOtherValue(string? rawValue) {
		EnvironmentBool.TryParse(rawValue, out var value).Should().BeFalse(
			"the caller owns the fallback; an unrecognised spelling must not parse"
		);
		value.Should().BeFalse();
	}
}
