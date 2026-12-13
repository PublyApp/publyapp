using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>
/// Pins the shared opt-in value contract both callers depend on: the #1319 boot-log probe
/// and the #2561 OpenAPI generation command. A padded value (env file, Windows CI secret,
/// shell quoting) must be accepted exactly like the bare one, and every other value must
/// refuse — the two gates can no longer disagree.
/// </summary>
public sealed class ExplicitOptInSpec {
	[Theory]
	[InlineData("1")]
	[InlineData("true")]
	[InlineData("TRUE")]
	[InlineData("True")]
	[InlineData(" 1 ")]
	[InlineData("\ttrue\n")]
	public void ItShouldAcceptOneOrTrueIgnoringWhitespaceAndCase(string rawValue) {
		ExplicitOptIn.IsAccepted(rawValue).Should().BeTrue(
			$"'{rawValue}' is the documented opt-in value; surrounding whitespace must "
				+ "not turn an explicit opt-in into a refusal"
		);
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("0")]
	[InlineData("yes")]
	[InlineData("true-ish")]
	public void ItShouldRefuseEveryOtherValue(string? rawValue) {
		ExplicitOptIn.IsAccepted(rawValue).Should().BeFalse(
			"only exactly 1 or true opts in; everything else must refuse loudly instead "
				+ "of falling back"
		);
	}
}
