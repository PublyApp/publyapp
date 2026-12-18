using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;
using PublyApp.Api.Modules.SocialAccounts.Providers.Discord;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.SocialAccounts.Providers.Mastodon;

/// <summary>
/// The registered <see cref="ISocialSessionProvider"/>: routes each open to the
/// provider that owns the account (#2174), so the publish job stays provider-blind.
/// An aggregated account gets an identity-only session; unmapped native providers are
/// refused explicitly, never through Bluesky.
/// </summary>
public sealed class RoutingSocialSessionAdapter : ISocialSessionProvider {
	private readonly AppDbContext _Db;
	private readonly IReadOnlyDictionary<SocialProvider, ISocialSessionProvider> _Providers;

	public RoutingSocialSessionAdapter(
		AppDbContext db,
		BlueskySessionAdapter bluesky,
		MastodonSessionAdapter mastodon,
		DiscordWebhookSessionAdapter discord
	) {
		this._Db = db;
		this._Providers = new (SocialProvider Network, ISocialSessionProvider Provider)[] {
			(SocialProvider.Bluesky, bluesky),
			(SocialProvider.Mastodon, mastodon),
			(SocialProvider.Pixelfed, mastodon),
			(SocialProvider.DiscordWebhook, discord),
		}.ToDictionary(entry => entry.Network, entry => entry.Provider);
	}

	public Task<SocialSessionResult> OpenSessionAsync(
		Guid socialAccountId,
		CancellationToken cancellationToken
	) {
		// Null route = the account's current one; the overload is for a caller that
		// holds a publication snapshot.
		return this._OpenAsync(socialAccountId, null, cancellationToken);
	}

	public Task<SocialSessionResult> OpenSessionForRouteAsync(
		Guid socialAccountId,
		DeliveryRoute route,
		CancellationToken cancellationToken
	) {
		return this._OpenAsync(socialAccountId, route, cancellationToken);
	}

	private async Task<SocialSessionResult> _OpenAsync(
		Guid socialAccountId,
		DeliveryRoute? route,
		CancellationToken cancellationToken
	) {
		var account = await this._FindAsync(socialAccountId, cancellationToken);
		if (account is null) {
			return new SocialSessionResult.AccountFailure("social account not found");
		}

		if ((route ?? account.DeliveryRoute) == DeliveryRoute.Aggregator) {
			return RoutingSocialSessionAdapter._AggregatedSession(account);
		}

		if (!this._Providers.TryGetValue(account.Provider, out var sessionProvider)) {
			// A wiring error, never an account problem: the publish job refuses a network with no
			// native integration before it asks for a session (#2739).
			return new SocialSessionResult.AccountFailure(
				$"no session provider is registered for network '{(int)account.Provider}'"
			);
		}

		return await sessionProvider.OpenSessionAsync(socialAccountId, cancellationToken);
	}

	private Task<_AccountIdentity?> _FindAsync(
		Guid socialAccountId,
		CancellationToken cancellationToken
	) {
		return (
			from a in this._Db.SocialAccount.AsNoTracking()
			where a.Id == socialAccountId && !a.IsDeleted
			select new _AccountIdentity(
				a.Provider, a.DeliveryRoute, a.AggregatorAccountId, a.DisplayHandle, a.Status
			)
		).FirstOrDefaultAsync(cancellationToken);
	}

	/// <summary>
	/// Identity only: the aggregator key is loaded by the publish provider. A native session
	/// refuses a disconnected account because its secret is erased; an aggregated account has
	/// no secret, so the disconnect is read from the status here, for every caller (publish now,
	/// a due post, a retry waiting in the queue).
	/// </summary>
	private static SocialSessionResult _AggregatedSession(_AccountIdentity account) {
		if (account.Status == SocialAccountStatus.Revoked) {
			return new SocialSessionResult.AccountFailure(
				"this account was disconnected; connect it again to publish"
			);
		}

		if (string.IsNullOrWhiteSpace(account.AggregatorAccountId)) {
			return new SocialSessionResult.AccountFailure(
				"this account is marked as aggregated but has no aggregator account id; re-import it"
			);
		}

		return new SocialSessionResult.Opened(new SocialSession(
			Did: account.AggregatorAccountId,
			Handle: account.DisplayHandle,
			AccessJwt: string.Empty,
			PdsHost: string.Empty
		));
	}

	private sealed record _AccountIdentity(
		SocialProvider Provider,
		DeliveryRoute DeliveryRoute,
		string? AggregatorAccountId,
		string DisplayHandle,
		SocialAccountStatus Status
	);
}
