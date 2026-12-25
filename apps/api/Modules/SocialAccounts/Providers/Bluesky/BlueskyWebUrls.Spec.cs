using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;

public sealed class BlueskyWebUrlsSpec {
	[Fact]
	public void ItShouldBuildThePostAddressBlueskyServes() {
		// The literal is Bluesky's public address (checked live: /profile/ answers 200, /role/ answers 404).
		BlueskyWebUrls.Post("did:plc:abc", "3k2x").Should().Be("https://bsky.app/profile/did:plc:abc/post/3k2x");
	}
}
