using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Entities;

public sealed class PublicationFailureCategoryWireSpec {
	[Theory]
	[InlineData("the social account needs reconnecting")]
	[InlineData("The provider refused the post content")]
	[InlineData("the provider could not be reached; try again later")]
	[InlineData("the outcome could not be classified")]
	[InlineData("it may already be on the provider; check the role, then mark it published or retry")]
	public void ItShouldReadALegacyDefaultSentenceAsNoCause(string legacyDefault) {
		PublicationFailureCategoryWire.CauseOrNull(legacyDefault).Should().BeNull();
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("​⠀")]
	public void ItShouldReadAnInvisibleCauseAsNoCause(string? cause) {
		PublicationFailureCategoryWire.CauseOrNull(cause).Should().BeNull();
	}

	[Fact]
	public void ItShouldKeepAProviderWrittenCause() {
		PublicationFailureCategoryWire.CauseOrNull("Bluesky refused the credentials")
			.Should().Be("Bluesky refused the credentials");
	}

	[Fact]
	public void ItShouldFormatTheCategoryOnlyForFailureStatuses() {
		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Published, null).Should().BeNull();
		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Failed, null).Should().Be("unknown");
		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Paused, null).Should().Be("reconnect");
		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Failed, PublicationFailureCategory.NeedsReview)
			.Should().Be("needs_review");
	}
}
