namespace PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;

/// <summary>
/// Public web addresses of Bluesky. They belong to the network, not to our own words:
/// never derive them from a renamed concept of ours.
/// </summary>
public static class BlueskyWebUrls {
	/// <summary>The page of a post: <c>https://bsky.app/profile/{did}/post/{rkey}</c>.</summary>
	public static string Post(string did, string rkey) {
		return $"https://bsky.app/profile/{did}/post/{rkey}";
	}
}
