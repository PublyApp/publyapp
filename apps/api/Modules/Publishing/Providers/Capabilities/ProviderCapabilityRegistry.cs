using System.Text.Json;

using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Publishing.Providers.Capabilities;

/// <summary>
/// The one typed, code-defined source of provider limits (issue #2173). A new
/// provider adds one entry to the defaults table (plus its publish provider
/// and, if it counts text differently, one <see cref="ITextCountingRule"/>).
/// <see cref="Resolve"/> overlays the account's cached overrides on the defaults
/// and keeps using the last-known values until a reconnect replaces them.
/// </summary>
public static class ProviderCapabilityRegistry {
	public static readonly ProviderCapability Bluesky = new(
		SocialProvider.Bluesky,
		[new TextLimit(GraphemeCountingRule.Instance, 300), new TextLimit(ByteCountingRule.Instance, 3000)],
		// app.bsky.embed.images: at most four images, each blob at most
		// 1,000,000 bytes, static JPEG/PNG/WebP only (#2170).
		MaxImages: 4,
		MaxImageBytes: 1_000_000,
		AcceptedImageContentTypes: ["image/jpeg", "image/png", "image/webp"],
		// app.bsky.embed.video exists; alt text is encouraged, never required.
		SupportsVideo: true
	);

	// Mastodon's stock instance values; an account's overrides replace them with
	// what its instance advertises (#2174). Images stay the static types the app
	// can upload.
	public static readonly ProviderCapability Mastodon = new(
		SocialProvider.Mastodon,
		[new TextLimit(MastodonCountingRule.Default, 500)],
		MaxImages: 4,
		MaxImageBytes: 16_777_216,
		AcceptedImageContentTypes: ["image/jpeg", "image/png", "image/webp"],
		SupportsVideo: true
	);

	// Pixelfed (#2175): photo-first, so an image is required and a caption is not.
	// Stock values are the conservative fallback (4 images, 500 characters, JPEG/PNG)
	// when an instance advertises nothing; threads stay off (replies are comments).
	public static readonly ProviderCapability Pixelfed = new(
		SocialProvider.Pixelfed,
		[new TextLimit(Utf16CountingRule.Instance, 500)],
		MaxImages: 4,
		MaxImageBytes: 15_000_000,
		AcceptedImageContentTypes: ["image/jpeg", "image/png"],
		RequiresText: false,
		RequiresMedia: true,
		SupportsThreads: false
	);

	// Discord incoming webhook (#2175): 2000 characters, at most 10 attachments, a
	// conservative 8 MiB per file (the real cap depends on the server's tier).
	public static readonly ProviderCapability DiscordWebhook = new(
		SocialProvider.DiscordWebhook,
		[new TextLimit(Utf16CountingRule.Instance, 2000)],
		MaxImages: 10,
		MaxImageBytes: 8_388_608,
		AcceptedImageContentTypes: ["image/jpeg", "image/png", "image/webp"],
		SupportsThreads: false,
		SupportsVideo: true
	);

	// Facebook pages (#2343): 63,206 characters, 10 images up to 4 MB, text-only
	// allowed. MaxImages stays 0 until the aggregator media path ships.
	public static readonly ProviderCapability Facebook = new(
		SocialProvider.Facebook,
		[new TextLimit(Utf16CountingRule.Instance, 63_206)],
		MaxImages: 0,
		MaxImageBytes: 4_194_304,
		AcceptedImageContentTypes: ["image/jpeg", "image/png", "image/gif"],
		SupportsThreads: false
	);

	// Instagram professional accounts (#2343): 2,200-character caption, up to 20
	// carousel images, JPEG/PNG, caption optional, media required, no threads.
	// MaxImages stays 0 until the aggregator media path ships (slice 5), like Facebook.
	public static readonly ProviderCapability Instagram = new(
		SocialProvider.Instagram,
		[new TextLimit(Utf16CountingRule.Instance, 2_200)],
		MaxImages: 0,
		MaxImageBytes: 8_388_608,
		AcceptedImageContentTypes: ["image/jpeg", "image/png"],
		RequiresText: false,
		RequiresMedia: true,
		SupportsThreads: false
	);

	private static readonly JsonSerializerOptions _Json = new(JsonSerializerDefaults.Web);

	private static readonly IReadOnlyDictionary<SocialProvider, ProviderCapability> _Defaults =
		new Dictionary<SocialProvider, ProviderCapability> {
			[SocialProvider.Bluesky] = ProviderCapabilityRegistry.Bluesky,
			[SocialProvider.Mastodon] = ProviderCapabilityRegistry.Mastodon,
			[SocialProvider.Pixelfed] = ProviderCapabilityRegistry.Pixelfed,
			[SocialProvider.DiscordWebhook] = ProviderCapabilityRegistry.DiscordWebhook,
			[SocialProvider.Facebook] = ProviderCapabilityRegistry.Facebook,
			[SocialProvider.Instagram] = ProviderCapabilityRegistry.Instagram,
		};

	/// <summary>
	/// The most images any provider that can currently receive one accepts: providers
	/// at 0 (Facebook/Instagram until the aggregator media path ships) must not widen it.
	/// </summary>
	public static int MaxImagesPerPost {
		get {
			return ProviderCapabilityRegistry._Defaults.Values
				.Where(capability => capability.MaxImages > 0)
				.Max(capability => capability.MaxImages);
		}
	}

	/// <summary>
	/// The most images one follow-up segment can carry: the most any provider that
	/// publishes threads accepts (0 to 4 today, Bluesky and Mastodon), so a fifth image is
	/// refused when it is attached, not when the thread is published (#2181).
	/// </summary>
	public static int MaxImagesPerFollowUp {
		get {
			return ProviderCapabilityRegistry._Defaults.Values
				.Where(capability => capability.SupportsThreads)
				.Max(capability => capability.MaxImages);
		}
	}

	/// <summary>The largest per-image size any provider accepts.</summary>
	public static long MaxImageBytes {
		get { return ProviderCapabilityRegistry._Defaults.Values.Max(capability => capability.MaxImageBytes); }
	}

	/// <summary>
	/// Every image type a provider that can currently receive one accepts; a provider
	/// at 0 images contributes none and cannot widen the attach allow-list.
	/// </summary>
	public static IReadOnlyList<string> AcceptedImageContentTypes {
		get {
			return ProviderCapabilityRegistry._Defaults.Values
				.Where(capability => capability.MaxImages > 0)
				.SelectMany(capability => capability.AcceptedImageContentTypes)
				.Distinct()
				.ToList();
		}
	}

	public static ProviderCapability For(SocialProvider provider) {
		if (ProviderCapabilityRegistry._Defaults.TryGetValue(provider, out var capability)) {
			return capability;
		}

		throw new ArgumentOutOfRangeException(
			nameof(provider), provider, "Unhandled SocialProvider"
		);
	}

	/// <summary>
	/// The effective capability of one account: defaults overlaid with the last
	/// known overrides. <c>CapabilityRefreshedAt</c> is informational only, so a
	/// scheduled post is validated against the same limits at dispatch.
	/// </summary>
	public static ProviderCapability Resolve(SocialAccount account) {
		var defaults = ProviderCapabilityRegistry.For(account.Provider);
		if (string.IsNullOrWhiteSpace(account.CapabilityOverrides)) {
			return defaults;
		}

		CapabilityOverrides? overrides;
		try {
			overrides = JsonSerializer.Deserialize<CapabilityOverrides>(
				account.CapabilityOverrides,
				ProviderCapabilityRegistry._Json
			);
		} catch (JsonException) {
			return defaults;
		}

		if (overrides is null) {
			return defaults;
		}

		return defaults with {
			TextLimits = defaults.TextLimits
				.Select(limit => ProviderCapabilityRegistry._ApplyOverrides(limit, overrides))
				.ToList(),
			MaxImages = overrides.MaxImages ?? defaults.MaxImages,
			MaxImageBytes = overrides.MaxImageBytes ?? defaults.MaxImageBytes,
			AcceptedImageContentTypes =
				overrides.AcceptedImageContentTypes ?? defaults.AcceptedImageContentTypes,
		};
	}

	private static TextLimit _ApplyOverrides(TextLimit limit, CapabilityOverrides overrides) {
		var effective = limit;
		if (overrides.TextLimits is not null
			&& overrides.TextLimits.TryGetValue(limit.Rule.Unit, out var max)
			&& max > 0) {
			effective = effective with { Max = max };
		}

		if (effective.Rule is MastodonCountingRule && overrides.UrlLength is > 0) {
			effective = effective with { Rule = new MastodonCountingRule(overrides.UrlLength.Value) };
		}

		return effective;
	}
}
