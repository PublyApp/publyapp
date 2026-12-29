using System.Text.Json;
using System.Text.Json.Serialization;

using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Posts.Validation;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Services;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>Ordered subset of the post's images plus per-image alt text (#2172).</summary>
/// <param name="AssetIds">Publish order; null keeps every image of the post in its order.</param>
/// <param name="AltTexts">Alt text by asset id; a blank value clears the alt text.</param>
public sealed record RenditionMediaOverride(
	IReadOnlyList<Guid>? AssetIds,
	IReadOnlyDictionary<Guid, string> AltTexts
);

/// <summary>
/// The typed view of a <see cref="Rendition"/> row: ONLY what a destination
/// overrides. Segment positions are 0-based (0 = the root segment), the same
/// numbering as <c>PublicationSegmentResult</c>.
/// </summary>
public sealed record RenditionOverrides(
	IReadOnlyDictionary<int, string> Texts,
	RenditionMediaOverride? Media
) {
	public static readonly RenditionOverrides None = new(
		new Dictionary<int, string>(), null
	);

	private static readonly JsonSerializerOptions _Json = new(JsonSerializerDefaults.Web);

	public bool IsEmpty {
		get { return this.Texts.Count == 0 && this.Media is null; }
	}

	/// <summary>
	/// True when moving from this set to <paramref name="next"/> would alter what the
	/// first <paramref name="published"/> segments were sent with: any text override at
	/// a published position, or the media override once the root segment is published.
	/// </summary>
	public bool ChangesPublishedSegments(RenditionOverrides next, int published) {
		if (published == 0) {
			return false;
		}

		for (var position = 0; position < published; position++) {
			var hadText = this.Texts.TryGetValue(position, out var before);
			var hasText = next.Texts.TryGetValue(position, out var after);
			if (hadText != hasText || before != after) {
				return true;
			}
		}

		return !RenditionOverrides._SameMedia(this.Media, next.Media);
	}

	private static bool _SameMedia(RenditionMediaOverride? left, RenditionMediaOverride? right) {
		if (left is null || right is null) {
			return left is null && right is null;
		}

		return (left.AssetIds ?? []).SequenceEqual(right.AssetIds ?? [])
			&& left.AltTexts.Count == right.AltTexts.Count
			&& left.AltTexts.All(entry => right.AltTexts.TryGetValue(entry.Key, out var other)
				&& other == entry.Value);
	}

	public static RenditionOverrides FromRow(Rendition row) {
		return new RenditionOverrides(
			RenditionOverrides.ReadTexts(row.TextOverrides),
			RenditionOverrides._ReadMedia(row.MediaOverride)
		);
	}

	/// <summary>Parses just the text map (list/queue previews only need segment 0).</summary>
	public static IReadOnlyDictionary<int, string> ReadTexts(string? json) {
		if (string.IsNullOrWhiteSpace(json)) {
			return new Dictionary<int, string>();
		}

		return JsonSerializer.Deserialize<Dictionary<int, string>>(json, RenditionOverrides._Json)
			?? new Dictionary<int, string>();
	}

	public void WriteTo(Rendition row) {
		row.TextOverrides = JsonSerializer.Serialize(this.Texts, RenditionOverrides._Json);
		row.MediaOverride = this.Media is null
			? null
			: JsonSerializer.Serialize(
				new MediaJson { AssetIds = this.Media.AssetIds?.ToList(), AltTexts = this.Media.AltTexts.ToDictionary() },
				RenditionOverrides._Json
			);
	}

	private static RenditionMediaOverride? _ReadMedia(string? json) {
		if (string.IsNullOrWhiteSpace(json)) {
			return null;
		}

		var media = JsonSerializer.Deserialize<MediaJson>(json, RenditionOverrides._Json);
		return media is null
			? null
			: new RenditionMediaOverride(media.AssetIds, media.AltTexts ?? []);
	}

	private sealed class MediaJson {
		[JsonPropertyName("assetIds")]
		public List<Guid>? AssetIds { get; set; }

		[JsonPropertyName("altTexts")]
		public Dictionary<Guid, string>? AltTexts { get; set; }
	}
}

/// <summary>Why an override set is structurally unusable (before provider limits apply).</summary>
public enum RenditionOverrideFailureKind {
	// A text override for a segment the post does not have: overrides never add segments.
	SegmentOutOfRange,
	SegmentTextBlank,
	SegmentTextTooLong,
	UnknownAsset,
	DuplicateAsset,
	AltTextTooLong,
}

/// <param name="SegmentNumber">1-based segment at fault, 0 when none.</param>
public sealed record RenditionOverrideFailure(
	RenditionOverrideFailureKind Kind,
	string Cause,
	int SegmentNumber = 0,
	Guid? AssetId = null,
	string? Destination = null,
	Guid? SocialAccountId = null
);

/// <summary>
/// Wire parsing for the destination list and override objects of the schedule,
/// publish-now and rendition endpoints. The validators call the <c>TryParse*</c>
/// methods; the handlers call them again after validation to read the values.
/// </summary>
public static class RenditionWire {
	public const int MaxDestinations = 50;

	// Same cap as the accountIds shape of publish-now.
	public const int PublishNowMaxDestinations = 20;

	/// <summary>One parsed destination of a multi-destination request.</summary>
	public sealed record Destination(
		Guid SocialAccountId,
		DateTime? ScheduledAtUtc,
		RenditionOverrides? Overrides
	);

	public static bool TryParseDestinations(
		JsonElement element,
		bool allowSchedule,
		out List<Destination> destinations,
		out string error,
		int maxDestinations = RenditionWire.MaxDestinations
	) {
		destinations = [];
		error = string.Empty;
		if (element.ValueKind != JsonValueKind.Array) {
			error = "destinations must be an array";
			return false;
		}

		if (element.GetArrayLength() < 1 || element.GetArrayLength() > maxDestinations) {
			error = $"destinations must hold 1 to {maxDestinations} items";
			return false;
		}

		var index = 0;
		foreach (var item in element.EnumerateArray()) {
			var label = $"destinations[{index}]";
			index += 1;
			if (!RenditionWire._TryParseDestination(item, label, allowSchedule, out var destination, out error)) {
				return false;
			}

			if (destinations.Any(existing => existing.SocialAccountId == destination.SocialAccountId)) {
				error = $"{label}.socialAccountId is listed twice";
				return false;
			}

			destinations.Add(destination);
		}

		return true;
	}

	private static bool _TryParseDestination(
		JsonElement item,
		string label,
		bool allowSchedule,
		out Destination destination,
		out string error
	) {
		destination = new Destination(Guid.Empty, null, null);
		error = string.Empty;
		if (item.ValueKind != JsonValueKind.Object) {
			error = $"{label} must be an object";
			return false;
		}

		if (!item.TryGetProperty("socialAccountId", out var idElement)
			|| idElement.ValueKind != JsonValueKind.String
			|| !Guid.TryParse(idElement.GetString(), out var accountId)) {
			error = $"{label}.socialAccountId must be a valid GUID";
			return false;
		}

		if (!RenditionWire._TryParseScheduledAt(item, label, allowSchedule, out var scheduledAt, out error)) {
			return false;
		}

		RenditionOverrides? overrides = null;
		if (item.TryGetProperty("overrides", out var overridesElement)
			&& overridesElement.ValueKind != JsonValueKind.Null
			&& !RenditionWire.TryParseOverrides(overridesElement, out overrides, out var overridesError)) {
			error = $"{label}.overrides: {overridesError}";
			return false;
		}

		destination = new Destination(accountId, scheduledAt, overrides);
		return true;
	}

	private static bool _TryParseScheduledAt(
		JsonElement item,
		string label,
		bool allowSchedule,
		out DateTime? scheduledAt,
		out string error
	) {
		scheduledAt = null;
		error = string.Empty;
		if (!item.TryGetProperty("scheduledAt", out var element) || element.ValueKind == JsonValueKind.Null) {
			return true;
		}

		if (!allowSchedule) {
			error = $"{label}.scheduledAt is not accepted here";
			return false;
		}

		if (element.ValueKind != JsonValueKind.String || !DateUtils.TryParseIsoUtc(element.GetString(), out var parsed)) {
			error = $"{label}.scheduledAt must be a valid ISO 8601 date";
			return false;
		}

		scheduledAt = parsed;
		return true;
	}

	public static bool TryParseOverrides(
		JsonElement element,
		out RenditionOverrides overrides,
		out string error
	) {
		overrides = RenditionOverrides.None;
		error = "must be an object";
		if (element.ValueKind != JsonValueKind.Object) {
			return false;
		}

		element.TryGetProperty("segments", out var segments);
		element.TryGetProperty("media", out var media);
		return RenditionWire.TryParseOverrides(segments, media, out overrides, out error);
	}

	/// <summary>
	/// Parses the two override parts (each may be Undefined/null = not overridden).
	/// Shared by the nested <c>overrides</c> object and the rendition PUT body.
	/// </summary>
	public static bool TryParseOverrides(
		JsonElement segments,
		JsonElement mediaElement,
		out RenditionOverrides overrides,
		out string error
	) {
		overrides = RenditionOverrides.None;
		error = string.Empty;
		var texts = new Dictionary<int, string>();
		if (segments.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null)) {
			if (segments.ValueKind != JsonValueKind.Array) {
				error = "segments must be an array";
				return false;
			}

			foreach (var segment in segments.EnumerateArray()) {
				if (segment.ValueKind != JsonValueKind.Object
					|| !segment.TryGetProperty("position", out var position)
					|| !position.TryGetInt32(out var positionValue)
					|| positionValue < 0
					|| !segment.TryGetProperty("text", out var text)
					|| text.ValueKind != JsonValueKind.String
					|| !texts.TryAdd(positionValue, text.GetString() ?? string.Empty)) {
					error = "segments must hold unique {position, text} items";
					return false;
				}
			}
		}

		RenditionMediaOverride? media = null;
		if (mediaElement.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null)
			&& !RenditionWire._TryParseMedia(mediaElement, out media, out error)) {
			return false;
		}

		overrides = new RenditionOverrides(texts, media);
		return true;
	}

	private static bool _TryParseMedia(
		JsonElement element,
		out RenditionMediaOverride? media,
		out string error
	) {
		media = null;
		error = "media must be {assetIds, altTexts}";
		if (element.ValueKind != JsonValueKind.Object) {
			return false;
		}

		List<Guid>? assetIds = null;
		if (element.TryGetProperty("assetIds", out var ids) && ids.ValueKind != JsonValueKind.Null) {
			if (!ids.TryGetGuidArray(out var parsedAssetIds, out _)) {
				return false;
			}

			assetIds = parsedAssetIds;
		}

		var altTexts = new Dictionary<Guid, string>();
		if (element.TryGetProperty("altTexts", out var alts) && alts.ValueKind != JsonValueKind.Null) {
			if (alts.ValueKind != JsonValueKind.Array) {
				return false;
			}

			foreach (var alt in alts.EnumerateArray()) {
				if (alt.ValueKind != JsonValueKind.Object
					|| !alt.TryGetProperty("assetId", out var assetId)
					|| assetId.ValueKind != JsonValueKind.String
					|| !Guid.TryParse(assetId.GetString(), out var assetGuid)
					|| !alt.TryGetProperty("altText", out var altText)
					|| altText.ValueKind != JsonValueKind.String
					|| !altTexts.TryAdd(assetGuid, altText.GetString() ?? string.Empty)) {
					return false;
				}
			}
		}

		media = new RenditionMediaOverride(assetIds, altTexts);
		error = string.Empty;
		return true;
	}

	/// <summary>Structural bounds checked once the post's content is known.</summary>
	public static RenditionOverrideFailure? Validate(
		SourceContent source,
		RenditionOverrides overrides
	) {
		return RenditionWire._ValidateTexts(source, overrides.Texts)
			?? (overrides.Media is null ? null : RenditionWire._ValidateMedia(source, overrides.Media));
	}

	private static RenditionOverrideFailure? _ValidateTexts(
		SourceContent source,
		IReadOnlyDictionary<int, string> texts
	) {
		var segmentCount = source.FollowUps.Count + 1;
		foreach (var (position, text) in texts.OrderBy(entry => entry.Key)) {
			var number = position + 1;
			if (position >= segmentCount) {
				return new RenditionOverrideFailure(
					RenditionOverrideFailureKind.SegmentOutOfRange,
					$"Segment {number} does not exist: the post has {segmentCount}. "
						+ "A customized destination can change segment texts, not their number.",
					number
				);
			}

			if (string.IsNullOrWhiteSpace(text)) {
				return new RenditionOverrideFailure(
					RenditionOverrideFailureKind.SegmentTextBlank,
					$"Segment {number}: a customized text cannot be blank. "
						+ "Reset the destination to inherit the shared text.",
					number
				);
			}

			if (text.Length > PostValidationRules.BodyMaxLength) {
				return new RenditionOverrideFailure(
					RenditionOverrideFailureKind.SegmentTextTooLong,
					$"Segment {number}: the text is longer than "
						+ $"{PostValidationRules.BodyMaxLength} characters.",
					number
				);
			}
		}

		return null;
	}

	private static RenditionOverrideFailure? _ValidateMedia(
		SourceContent source,
		RenditionMediaOverride media
	) {
		var known = source.Assets.Select(asset => asset.Id).ToHashSet();
		return RenditionWire._ValidateImageOrder(media.AssetIds ?? [], known)
			?? RenditionWire._ValidateImageAltTexts(media.AltTexts, known);
	}

	private static RenditionOverrideFailure? _ValidateImageOrder(
		IReadOnlyList<Guid> assetIds,
		HashSet<Guid> known
	) {
		var seen = new HashSet<Guid>();
		foreach (var assetId in assetIds) {
			if (!known.Contains(assetId)) {
				return RenditionWire._UnknownAsset(assetId);
			}

			if (!seen.Add(assetId)) {
				return new RenditionOverrideFailure(
					RenditionOverrideFailureKind.DuplicateAsset,
					$"Image {assetId} is listed twice.",
					AssetId: assetId
				);
			}
		}

		return null;
	}

	private static RenditionOverrideFailure? _ValidateImageAltTexts(
		IReadOnlyDictionary<Guid, string> altTexts,
		HashSet<Guid> known
	) {
		foreach (var (assetId, altText) in altTexts) {
			if (!known.Contains(assetId)) {
				return RenditionWire._UnknownAsset(assetId);
			}

			if (altText.Length > PostValidationRules.ImageAltTextMaxLength) {
				return new RenditionOverrideFailure(
					RenditionOverrideFailureKind.AltTextTooLong,
					$"The alt text of image {assetId} is longer than "
						+ $"{PostValidationRules.ImageAltTextMaxLength} characters.",
					AssetId: assetId
				);
			}
		}

		return null;
	}

	private static RenditionOverrideFailure _UnknownAsset(Guid assetId) {
		return new RenditionOverrideFailure(
			RenditionOverrideFailureKind.UnknownAsset,
			$"Image {assetId} does not belong to this post.",
			AssetId: assetId
		);
	}
}
