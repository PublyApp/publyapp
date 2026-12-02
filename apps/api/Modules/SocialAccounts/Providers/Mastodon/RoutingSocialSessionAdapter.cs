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
/// An aggregated account gets an identity-only session (the key never enters
/// <see cref="SocialSession"/>); an unmapped native provider is an explicit refusal,
/// never a fallthrough to Bluesky.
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
			return new SocialSessionResult.AccountFailure(
				account.Provider is SocialProvider.Facebook or SocialProvider.Instagram
					? $"no native integration for {SocialAccountWire.FormatProviderLabel(account.Provider)} yet"
					: $"no session provider is registered for network '{(int)account.Provider}'"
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
				a.Provider, a.DeliveryRoute, a.AggregatorAccountId, a.DisplayHandle
			)
		).FirstOrDefaultAsync(cancellationToken);
	}

	/// <summary>Identity only: the aggregator key is loaded by the publish provider.</summary>
	private static SocialSessionResult _AggregatedSession(_AccountIdentity account) {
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
		string DisplayHandle
	);
}
