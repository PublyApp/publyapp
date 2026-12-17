using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Posts.Validation;

/// <summary>Pins the DB-free post body rules shared by the create and edit handlers.</summary>
public sealed class PostValidationRulesSpec {
	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("\t\n")]
	public void ItShouldRefuseABlankSubmittedBody(string body) {
		PostValidationRules.FindBlankBody(body).Should().NotBeNull();
	}

	[Theory]
	[InlineData(null)]
	[InlineData("hello")]
	public void ItShouldAcceptANotSubmittedOrNonBlankBody(string? body) {
		PostValidationRules.FindBlankBody(body).Should().BeNull();
	}

	[Fact]
	public void ItShouldRefuseABodyOverTheMaximumLength() {
		var body = new string('a', PostValidationRules.BodyMaxLength + 1);

		PostValidationRules.FindOversizeBody(body).Should().NotBeNull();
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	public void ItShouldAcceptANotSubmittedBodyOrOneAtTheLimit(string? body) {
		PostValidationRules.FindOversizeBody(body).Should().BeNull();
		PostValidationRules.FindOversizeBody(new string('a', PostValidationRules.BodyMaxLength))
			.Should().BeNull();
	}
}
