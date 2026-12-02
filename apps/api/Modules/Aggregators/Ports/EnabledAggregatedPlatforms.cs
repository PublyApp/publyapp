using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Aggregators.Ports;

/// <summary>
/// The platforms an aggregator route may import and publish. Empty until the route can
/// actually publish (<see cref="SocialProvider.Facebook"/> arrives with that slice,
/// <see cref="SocialProvider.Instagram"/> with the media path), so an account is never
/// importable before it can publish. The aggregator's other platforms are listed as
/// unsupported.
/// </summary>
public static class EnabledAggregatedPlatforms {
	public static IReadOnlySet<SocialProvider> Platforms { get; } = new HashSet<SocialProvider>();
}
