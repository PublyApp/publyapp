using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Aggregators.Ports;

/// <summary>
/// The platforms an aggregator route may import and publish, so an account is never
/// importable before it can publish. Facebook: text posts only (the media path, and so
/// Instagram, which requires an image, ships later).
/// </summary>
public static class EnabledAggregatedPlatforms {
	public static IReadOnlySet<SocialProvider> Platforms { get; } = new HashSet<SocialProvider> { SocialProvider.Facebook };
}
