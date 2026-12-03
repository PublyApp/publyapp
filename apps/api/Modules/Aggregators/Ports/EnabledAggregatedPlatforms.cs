using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Aggregators.Ports;

/// <summary>
/// The platforms an aggregator route may import and publish. Empty until the route can
/// publish, so an account is never importable before it can publish.
/// </summary>
public static class EnabledAggregatedPlatforms {
	public static IReadOnlySet<SocialProvider> Platforms { get; } = new HashSet<SocialProvider>();
}
