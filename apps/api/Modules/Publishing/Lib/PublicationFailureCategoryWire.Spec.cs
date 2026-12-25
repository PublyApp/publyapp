using FluentAssertions;

using PublyApp.Api.Modules.Publishing.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Lib;

public sealed class PublicationFailureCategoryWireSpec {
	[Theory]
	[InlineData("the social account needs reconnecting")]
	[InlineData("The provider refused the post content")]
	[InlineData("the provider could not be reached; try again later")]
	[InlineData("the outcome could not be classified")]
	[InlineData("it may already be on the provider; check the profile, then mark it published or retry")]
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
		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Failed, PublicationFailureCategory.Unsupported)
			.Should().Be("unsupported");
	}

	[Fact]
	public void ItShouldShowAnUnsupportedNetworkUnderItsOwnCategoryEvenWhenOnlyTheReasonIsStored() {
		PublicationFailureCategoryWire.FormatForStatus(
			PublicationStatus.Failed, null, PublicationFailureReason.ProviderNotSupported
		).Should().Be("unsupported");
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
		"it may already be on the provider, so it was not sent again: timeout. Check the profile, then mark it published or retry",
		PublicationFailureReason.AlreadyMaybePublished,
		"timeout"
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

	[Theory]
	[InlineData("Bluesky publishing is disabled by the operator; retry once it is enabled again", PublicationFailureReason.OperatorDisabled, null)]
	[InlineData("the post can no longer be published: the post is too long", PublicationFailureReason.PostUnpublishable, "the post is too long")]
	[InlineData("Mastodon refused the content: 422 too many characters", PublicationFailureReason.ContentRefused, "422 too many characters")]
	[InlineData("the page left the aggregator after an unconfirmed post; check the page", PublicationFailureReason.LeftAggregator, null)]
	[InlineData("cannot confirm the earlier write", PublicationFailureReason.CannotConfirm, null)]
	public void ItShouldReadALegacyJobHandlerSentenceAsItsReasonCode(
		string stored, PublicationFailureReason reason, string? cause
	) {
		var resolved = PublicationFailureCategoryWire.Resolve(stored, null);

		resolved.Should().Be(new PublicationFailureCause(reason, cause));
	}

	[Theory]
	[InlineData("image 2 is no longer available", null, 2)]
	[InlineData("image 1 of segment 3 is no longer available", 3, 1)]
	public void ItShouldReadALegacyMissingImageSentenceAsReasonAndNumbers(string stored, int? segment, int image) {
		var resolved = PublicationFailureCategoryWire.Resolve(stored, null);

		resolved.Should().Be(new PublicationFailureCause(
			PublicationFailureReason.MediaMissing, null, new PublicationFailureDetail(segment, null, image)
		));
	}

	[Fact]
	public void ItShouldReadTheLegacyProgressPrefixAsSegmentNumbersAndStackItOnAReason() {
		var resolved = PublicationFailureCategoryWire.Resolve(
			"Published 2 of 5 segments; segment 3 failed: Bluesky refused the content: 400 bad record", null
		);

		resolved.Should().Be(new PublicationFailureCause(
			PublicationFailureReason.ContentRefused, "400 bad record", new PublicationFailureDetail(3, 5, null)
		));
	}

	[Fact]
	public void ItShouldKeepOnlyTheProviderTextAfterALegacyProgressPrefixWithoutAReason() {
		var resolved = PublicationFailureCategoryWire.Resolve(
			"Published 1 of 3 segments; segment 2 failed: 503 later", null
		);

		resolved.Should().Be(new PublicationFailureCause(null, "503 later", new PublicationFailureDetail(2, 3, null)));
	}

	[Theory]
	[InlineData(
		"the social account needs reconnecting: Published 2 of 5 segments; segment 3 failed: 401 expired",
		PublicationFailureReason.AccountNeedsReconnect
	)]
	[InlineData(
		"publishing did not succeed after 5 attempts: Published 2 of 5 segments; segment 3 failed: 401 expired",
		PublicationFailureReason.AttemptsExhausted
	)]
	[InlineData(
		"it may already be on the provider, so it was not sent again: Published 2 of 5 segments; segment 3 failed: 401 expired",
		PublicationFailureReason.AlreadyMaybePublished
	)]
	public void ItShouldReadProgressNestedInsideALegacyReasonPrefix(string stored, PublicationFailureReason reason) {
		PublicationFailureCategoryWire.Resolve(stored, null).Should().Be(new PublicationFailureCause(
			reason, "401 expired", new PublicationFailureDetail(3, 5, null)
		));
	}

	[Theory]
	[InlineData("the page left the aggregator after an unconfirmed post; check the page", PublicationFailureReason.LeftAggregator)]
	[InlineData("cannot confirm the earlier write", PublicationFailureReason.CannotConfirm)]
	public void ItShouldResolveARowParkedWithAStoredReasonAndALegacySentenceToTheMatchingCode(
		string stored, PublicationFailureReason reason
	) {
		PublicationFailureCategoryWire.Resolve(stored, PublicationFailureReason.AlreadyMaybePublished)
			.Should().Be(new PublicationFailureCause(reason, null));
	}

	[Fact]
	public void ItShouldKeepTheStoredDetailOfARowWithoutAReason() {
		var stored = new PublicationFailureDetail(2, 3, null);

		PublicationFailureCategoryWire.Resolve("403 forbidden", null, stored)
			.Should().Be(new PublicationFailureCause(null, "403 forbidden", stored));
		PublicationFailureCategoryWire.Resolve("bad", PublicationFailureReason.ContentRefused, stored)
			.Should().Be(new PublicationFailureCause(PublicationFailureReason.ContentRefused, "bad", stored));
	}

	[Fact]
	public void ItShouldReadTheProgressPrefixOfARowThatAlreadyHasAReason() {
		PublicationFailureCategoryWire.Resolve(
			"Published 2 of 5 segments; segment 3 failed: 401 expired", PublicationFailureReason.AccountNeedsReconnect
		).Should().Be(new PublicationFailureCause(
			PublicationFailureReason.AccountNeedsReconnect, "401 expired", new PublicationFailureDetail(3, 5, null)
		));
	}

	[Theory]
	[InlineData(PublicationFailureReason.OperatorDisabled, "operator_disabled")]
	[InlineData(PublicationFailureReason.PostUnpublishable, "post_unpublishable")]
	[InlineData(PublicationFailureReason.ContentRefused, "content_refused")]
	[InlineData(PublicationFailureReason.MediaMissing, "media_missing")]
	[InlineData(PublicationFailureReason.LeftAggregator, "left_aggregator")]
	[InlineData(PublicationFailureReason.CannotConfirm, "cannot_confirm")]
	[InlineData(PublicationFailureReason.ProviderNotSupported, "provider_not_supported")]
	[InlineData(PublicationFailureReason.OrganisationUnusable, "organisation_unusable")]
	public void ItShouldFormatEachJobHandlerReasonAsItsWireCode(PublicationFailureReason reason, string wire) {
		PublicationFailureCategoryWire.FormatReason(reason).Should().Be(wire);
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

	[Theory]
	[InlineData(PublicationStatus.Failed, null, PublicationFailureReason.ContentRefused, "fix_content")]
	[InlineData(PublicationStatus.Failed, PublicationFailureCategory.Unknown, PublicationFailureReason.OperatorDisabled, "retry_later")]
	[InlineData(PublicationStatus.Paused, null, PublicationFailureReason.MediaMissing, "fix_content")]
	[InlineData(PublicationStatus.Paused, null, PublicationFailureReason.AccountNeedsReconnect, "reconnect")]
	[InlineData(PublicationStatus.Failed, null, PublicationFailureReason.AlreadyMaybePublished, "unknown")]
	[InlineData(PublicationStatus.Failed, PublicationFailureCategory.RetryLater, PublicationFailureReason.ContentRefused, "retry_later")]
	[InlineData(PublicationStatus.Failed, null, null, "unknown")]
	public void ItShouldFollowTheRecognisedReasonWhenNoCategoryWasStored(
		PublicationStatus status, PublicationFailureCategory? stored, PublicationFailureReason? reason, string expected
	) {
		PublicationFailureCategoryWire.FormatForStatus(status, stored, reason).Should().Be(expected);
	}

	[Fact]
	public void ItShouldShowALegacyRefusedContentRowAsFixContent() {
		var legacy = PublicationFailureCategoryWire.Resolve(
			"Published 2 of 5 segments; segment 3 failed: Mastodon refused the content: Text too long", null
		);

		PublicationFailureCategoryWire.FormatForStatus(PublicationStatus.Failed, null, legacy.Reason)
			.Should().Be("fix_content");
	}
}
