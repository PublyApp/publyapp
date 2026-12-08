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

	[Theory]
	[InlineData("the post behind this publication no longer exists", PublicationFailureReason.PostDeleted, null)]
	[InlineData("its social account was disconnected", PublicationFailureReason.AccountDisconnected, null)]
	[InlineData(
		"it was not published at its scheduled time because the account needed reconnection; retry to publish it now, or choose a new time",
		PublicationFailureReason.MissedWhilePaused,
		null
	)]
	[InlineData(
		"it may already be on the provider, so it was not sent again: timeout. Check the role, then mark it published or retry",
		PublicationFailureReason.AlreadyMaybePublished,
		"timeout"
	)]
	[InlineData("publishing did not succeed after 3 attempts: 503 from host", PublicationFailureReason.AttemptsExhausted, "503 from host")]
	[InlineData("the social account needs reconnecting: token expired", PublicationFailureReason.AccountNeedsReconnect, "token expired")]
	public void ItShouldReadALegacyEnglishSentenceAsItsReasonCode(
		string stored, PublicationFailureReason reason, string? cause
	) {
		var resolved = PublicationFailureCategoryWire.Resolve(stored, null);

		resolved.Reason.Should().Be(reason);
		resolved.Cause.Should().Be(cause);
	}

	[Fact]
	public void ItShouldKeepOnlyTheProviderTextOfANestedLegacySentence() {
		var resolved = PublicationFailureCategoryWire.Resolve(
			"it may already be on the provider, so it was not sent again: publishing did not succeed after 3 attempts: timeout. Check the role, then mark it published or retry",
			null
		);

		resolved.Should().Be(new PublicationFailureCause(PublicationFailureReason.AlreadyMaybePublished, "timeout"));
	}

	[Fact]
	public void ItShouldPreferTheStoredReasonAndKeepTheProviderCause() {
		var resolved = PublicationFailureCategoryWire.Resolve("timeout", PublicationFailureReason.AttemptsExhausted);

		resolved.Should().Be(new PublicationFailureCause(PublicationFailureReason.AttemptsExhausted, "timeout"));
		PublicationFailureCategoryWire.FormatReason(resolved.Reason).Should().Be("attempts_exhausted");
	}

	[Fact]
	public void ItShouldCarryNeitherReasonNorCauseOutsideFailureStatuses() {
		PublicationFailureCategoryWire.ResolveForStatus(PublicationStatus.Scheduled, "stale", PublicationFailureReason.PostDeleted)
			.Should().Be(new PublicationFailureCause(null, null));
	}
}
