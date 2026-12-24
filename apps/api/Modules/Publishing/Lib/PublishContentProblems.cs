using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// Maps a <see cref="PublishContentFailure"/> onto the 422 problem the three
/// publish entry points share: a typed translation key plus the machine-readable
/// <c>provider</c>, <c>limit</c>, <c>actual</c> and <c>unit</c> members.
/// </summary>
public static class PublishContentProblems {
	public static AppValidationProblemHttpResult ToProblem(
		PublishContentFailure failure
	) {
		var key = PublishContentProblems._KeyFor(failure.Kind);
		var extensions = new Dictionary<string, object?> {
			["provider"] = failure.Provider,
			["limit"] = failure.Limit,
			["actual"] = failure.Actual,
			["unit"] = failure.Unit,
		};
		if (failure.ImageIndex > 0) {
			extensions["imageIndex"] = failure.ImageIndex;
			extensions["contentType"] = failure.ContentType;
		}

		// The front builds the "use JPEG or PNG" sentence from these.
		if (failure.AcceptedImageContentTypes is not null) {
			extensions["acceptedImageContentTypes"] = failure.AcceptedImageContentTypes;
		}

		// The display name every sentence names the destination by (the wire id is no wording).
		var providerLabel = failure.ProviderLabel ?? PublishContentProblems._LabelOf(failure.Provider);
		if (providerLabel is not null) {
			extensions["providerLabel"] = providerLabel;
		}

		if (failure.Destination is not null) {
			extensions["destination"] = failure.Destination;
			extensions["socialAccountId"] = failure.SocialAccountId;
		}

		if (failure.SegmentNumber > 0) {
			extensions["segmentNumber"] = failure.SegmentNumber;
		}

		return TypedProblems.ValidationProblem(
			failure.Cause,
			key,
			new Dictionary<string, string[]> { ["body"] = [failure.Cause] },
			extensions
		);
	}

	public static AppValidationProblemHttpResult ToProblem(
		RenditionOverrideFailure failure
	) {
		var cause = failure.Destination is null
			? failure.Cause
			: $"{failure.Destination}: {failure.Cause}";
		var extensions = new Dictionary<string, object?> {
			["reason"] = failure.Kind.ToString(),
		};
		if (failure.SegmentNumber > 0) {
			extensions["segmentNumber"] = failure.SegmentNumber;
		}

		if (failure.Destination is not null) {
			extensions["destination"] = failure.Destination;
			extensions["socialAccountId"] = failure.SocialAccountId;
		}

		return TypedProblems.ValidationProblem(
			cause,
			ResponseKeys.PublishRenditionInvalid,
			new Dictionary<string, string[]> { ["overrides"] = [cause] },
			extensions
		);
	}

	private static string? _LabelOf(string providerWire) {
		var provider = SocialAccountWire.ParseProvider(providerWire);
		return provider is null ? null : SocialAccountWire.FormatProviderLabel(provider.Value);
	}

	private static TranslationKey _KeyFor(PublishContentFailureKind kind) {
		if (kind == PublishContentFailureKind.Empty) {
			return ResponseKeys.PublishContentEmpty;
		}

		if (kind == PublishContentFailureKind.MediaRequired) {
			return ResponseKeys.PublishMediaRequired;
		}

		if (kind == PublishContentFailureKind.ThreadsUnsupported) {
			return ResponseKeys.PublishThreadsUnsupported;
		}

		if (kind == PublishContentFailureKind.TooManyImages) {
			return ResponseKeys.PublishImagesTooMany;
		}

		if (kind == PublishContentFailureKind.ProviderDisabled) {
			return ResponseKeys.PublishProviderDisabled;
		}

		if (kind == PublishContentFailureKind.AltTextRequired) {
			return ResponseKeys.PublishImageAltTextRequired;
		}

		if (kind == PublishContentFailureKind.UnsupportedImageType) {
			return ResponseKeys.PublishImageUnsupportedType;
		}

		if (kind is not PublishContentFailureKind.TooLong) {
			throw new InvalidOperationException($"Unexpected publish content failure kind: {kind}");
		}

		return ResponseKeys.PublishContentTooLong;
	}
}
