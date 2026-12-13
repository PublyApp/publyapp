
using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>
/// The OAuth app PublyApp registered on one Mastodon or Pixelfed instance
/// (<c>POST /api/v1/apps</c>, #2174). One row per instance host, shared by every
/// tenant (the app only identifies PublyApp to that instance; each user still
/// authorizes with their own account). The client secret is encrypted with the
/// provider-specific credential protector and never leaves the server.
/// </summary>
public class OAuthAppRegistration : BaseAttributes, INoTenantEntity {
	public required string Host { get; set; }

	// One app per (host, network): Mastodon and Pixelfed register different scopes,
	// so they must never overwrite each other's client (#2175).
	public SocialProvider Provider { get; set; } = SocialProvider.Mastodon;

	public required string ClientId { get; set; }

	public required string ProtectedClientSecret { get; set; }

	public required string Scopes { get; set; }

	// The tenant whose connect attempt triggered the (latest) registration on the instance
	// and when: the per-tenant quota on new-host registrations counts these (#2186).
	public Guid? RegisteredByTenantId { get; set; }

	public DateTime? RegisteredAt { get; set; }

	// The redirect the instance has on record: a changed FRONT_URL registers anew.
	public required string RedirectUri { get; set; }
}
