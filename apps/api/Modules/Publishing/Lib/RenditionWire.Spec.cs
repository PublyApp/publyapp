using System.Text.Json;

using FluentAssertions;

using PublyApp.Api.Modules.Publishing.Services;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>Wire parsing of destinations and the structural bounds of rendition overrides (#2172).</summary>
public sealed class RenditionWireSpec {
	private const string _Id = "6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
	private const string _Other = "7f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

	private static string? _ParseError(string json, bool allowSchedule = true, int max = RenditionWire.MaxDestinations) {
		using var document = JsonDocument.Parse(json);
		return RenditionWire.TryParseDestinations(document.RootElement, allowSchedule, out _, out var error, max)
			? null
			: error;
	}

	[Theory]
	[InlineData("{}", "destinations must be an array")]
	[InlineData("[]", "destinations must hold 1 to 50 items")]
	[InlineData("""[{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f"},{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f"}]""",
		"destinations[1].socialAccountId is listed twice")]
	[InlineData("[1]", "destinations[0] must be an object")]
	[InlineData("[{}]", "destinations[0].socialAccountId must be a valid GUID")]
	[InlineData("""[{"socialAccountId":5}]""", "destinations[0].socialAccountId must be a valid GUID")]
	[InlineData("""[{"socialAccountId":"nope"}]""", "destinations[0].socialAccountId must be a valid GUID")]
	[InlineData("""[{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f","scheduledAt":5}]""",
		"destinations[0].scheduledAt must be a valid ISO 8601 date")]
	[InlineData("""[{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f","scheduledAt":"soon"}]""",
		"destinations[0].scheduledAt must be a valid ISO 8601 date")]
	[InlineData("""[{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f","overrides":5}]""",
		"destinations[0].overrides: must be an object")]
	[InlineData("""[{"socialAccountId":"6f0c1b3e-1a2b-4c3d-8e9f-0a1b2c3d4e5f","overrides":{"segments":{}}}]""",
		"destinations[0].overrides: segments must be an array")]
	public void ItShouldNameTheDestinationFieldThatIsInvalid(string json, string expected) {
		RenditionWireSpec._ParseError(json).Should().Be(expected);
	}

	[Fact]
	public void ItShouldRefuseAScheduleWhereNoneIsAcceptedButIgnoreANullOne() {
		RenditionWireSpec._ParseError(
			$$"""[{"socialAccountId":"{{RenditionWireSpec._Id}}","scheduledAt":"2030-01-01T10:00:00Z"}]""",
			allowSchedule: false
		).Should().Be("destinations[0].scheduledAt is not accepted here");

		RenditionWireSpec._ParseError(
			$$"""[{"socialAccountId":"{{RenditionWireSpec._Id}}","scheduledAt":null,"overrides":null}]""",
			allowSchedule: false
		).Should().BeNull();
	}

	[Fact]
	public void ItShouldHonourTheCallersDestinationCap() {
		var two = $$"""[{"socialAccountId":"{{RenditionWireSpec._Id}}"},{"socialAccountId":"{{RenditionWireSpec._Other}}"}]""";
		RenditionWireSpec._ParseError(two, max: 1).Should().Be("destinations must hold 1 to 1 items");
		RenditionWireSpec._ParseError(two, max: 2).Should().BeNull();
	}

	[Fact]
	public void ItShouldReadEveryDestinationWithItsScheduleAndOverrides() {
		using var document = JsonDocument.Parse(
			$$$"""
			[
			  {"socialAccountId":"{{{RenditionWireSpec._Id}}}","scheduledAt":"2030-01-01T10:00:00Z",
			   "overrides":{"segments":[{"position":0,"text":"hi"}]}},
			  {"socialAccountId":"{{{RenditionWireSpec._Other}}}"}
			]
			"""
		);

		RenditionWire.TryParseDestinations(document.RootElement, true, out var destinations, out var error)
			.Should().BeTrue(error);

		destinations.Should().HaveCount(2);
		destinations[0].SocialAccountId.Should().Be(Guid.Parse(RenditionWireSpec._Id));
		destinations[0].ScheduledAtUtc.Should().Be(new DateTime(2030, 1, 1, 10, 0, 0, DateTimeKind.Utc));
		var overrides = destinations[0].Overrides;
		Assert.NotNull(overrides);
		overrides.Texts.Should().ContainSingle().Which.Value.Should().Be("hi");
		destinations[1].ScheduledAtUtc.Should().BeNull();
		destinations[1].Overrides.Should().BeNull();
	}

	private static SourceContent _Source(int followUps, params Guid[] assetIds) {
		return new SourceContent(
			"root",
			Enumerable.Repeat("follow-up", followUps).ToList(),
			assetIds.Select(id => new ContentAsset(id, "p", "image/png", null, 1, 1)).ToList()
		);
	}

	private static RenditionOverrideFailure _Failure(RenditionOverrideFailure? failure) {
		Assert.NotNull(failure);
		return failure;
	}

	private static RenditionOverrideFailure? _Validate(
		SourceContent source,
		IReadOnlyDictionary<int, string>? texts = null,
		RenditionMediaOverride? media = null
	) {
		return RenditionWire.Validate(source, new RenditionOverrides(texts ?? new Dictionary<int, string>(), media));
	}

	[Fact]
	public void ItShouldCheckSegmentTextsInPositionOrder() {
		var source = RenditionWireSpec._Source(followUps: 1);

		var firstFailure = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source, new Dictionary<int, string> { [5] = "x", [1] = " " }
		));
		firstFailure.Kind.Should().Be(RenditionOverrideFailureKind.SegmentTextBlank);
		firstFailure.SegmentNumber.Should().Be(2, "position 1 is checked first and is blank, not out of range");
	}

	[Fact]
	public void ItShouldRefuseABlankOrTooLongSegmentTextAndAnOutOfRangeOne() {
		var source = RenditionWireSpec._Source(followUps: 1);

		RenditionWireSpec._Failure(RenditionWireSpec._Validate(source, new Dictionary<int, string> { [0] = " " })).Kind
			.Should().Be(RenditionOverrideFailureKind.SegmentTextBlank);
		RenditionWireSpec._Failure(RenditionWireSpec._Validate(source, new Dictionary<int, string> { [0] = new string('a', 100_000) })).Kind
			.Should().Be(RenditionOverrideFailureKind.SegmentTextTooLong);
		var outOfRange = RenditionWireSpec._Failure(RenditionWireSpec._Validate(source, new Dictionary<int, string> { [2] = "x" }));
		outOfRange.Kind.Should().Be(RenditionOverrideFailureKind.SegmentOutOfRange);
		outOfRange.SegmentNumber.Should().Be(3);
		RenditionWireSpec._Validate(source, new Dictionary<int, string> { [0] = "ok", [1] = "ok" }).Should().BeNull();
	}

	[Fact]
	public void ItShouldRefuseAnUnknownOrRepeatedImageAndAnOverlongAltText() {
		var known = Guid.NewGuid();
		var stranger = Guid.NewGuid();
		var source = RenditionWireSpec._Source(0, known);

		var unknownOrder = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source, media: new RenditionMediaOverride([known, stranger], new Dictionary<Guid, string>())
		));
		unknownOrder.Kind.Should().Be(RenditionOverrideFailureKind.UnknownAsset);
		unknownOrder.AssetId.Should().Be(stranger);

		var repeated = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source, media: new RenditionMediaOverride([known, known], new Dictionary<Guid, string>())
		));
		repeated.Kind.Should().Be(RenditionOverrideFailureKind.DuplicateAsset);
		repeated.AssetId.Should().Be(known);

		var unknownAlt = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source, media: new RenditionMediaOverride(null, new Dictionary<Guid, string> { [stranger] = "a" })
		));
		unknownAlt.Kind.Should().Be(RenditionOverrideFailureKind.UnknownAsset);

		var longAlt = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source, media: new RenditionMediaOverride(null, new Dictionary<Guid, string> { [known] = new string('a', 100_000) })
		));
		longAlt.Kind.Should().Be(RenditionOverrideFailureKind.AltTextTooLong);
		longAlt.AssetId.Should().Be(known);

		RenditionWireSpec._Validate(
			source, media: new RenditionMediaOverride([known], new Dictionary<Guid, string> { [known] = "fine" })
		).Should().BeNull();
	}

	[Fact]
	public void ItShouldCheckImageOrderBeforeAltTexts() {
		var known = Guid.NewGuid();
		var stranger = Guid.NewGuid();
		var source = RenditionWireSpec._Source(0, known);

		var order = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source,
			media: new RenditionMediaOverride([known, known], new Dictionary<Guid, string> { [stranger] = "a" })
		));
		order.Kind.Should().Be(RenditionOverrideFailureKind.DuplicateAsset);
	}

	[Fact]
	public void ItShouldCheckSegmentTextsBeforeImages() {
		var stranger = Guid.NewGuid();
		var source = RenditionWireSpec._Source(0, Guid.NewGuid());

		var text = RenditionWireSpec._Failure(RenditionWireSpec._Validate(
			source,
			new Dictionary<int, string> { [0] = " " },
			new RenditionMediaOverride([stranger], new Dictionary<Guid, string>())
		));
		text.Kind.Should().Be(RenditionOverrideFailureKind.SegmentTextBlank);
	}
}
