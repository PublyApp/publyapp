using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Lib;
using PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;

namespace PublyApp.Api.Modules.SocialAccounts.Services;

public record FindSocialAccountsArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	Guid? ProjectId
) {
	public const string DefaultSortId = "created_at";
}

public abstract record FindSocialAccountsResult {
	public sealed record Success(CursorPaginatedResult<SocialAccountListItem> Data)
		: FindSocialAccountsResult;

	public sealed record CursorNotFound(string Cursor) : FindSocialAccountsResult;

	public sealed record InvalidSortId(string SortId) : FindSocialAccountsResult;
}

public abstract record ConnectSocialAccountResult {
	public sealed record Connected(SocialAccount Account, bool AlreadyConnected)
		: ConnectSocialAccountResult;

	/// <summary>Bluesky refused the credentials/identifier — nothing was stored.</summary>
	public sealed record Refused(string Reason) : ConnectSocialAccountResult;

	/// <summary>Bluesky could not be reached — nothing was stored.</summary>
	public sealed record Unreachable() : ConnectSocialAccountResult;
}

public abstract record ReconnectSocialAccountResult {
	public sealed record Reconnected(SocialAccount Account) : ReconnectSocialAccountResult;

	public sealed record NotFound() : ReconnectSocialAccountResult;

	/// <summary>Bluesky refused the new secret — the stored row is untouched.</summary>
	public sealed record Refused(string Reason) : ReconnectSocialAccountResult;

	public sealed record Unreachable() : ReconnectSocialAccountResult;
}

public abstract record DisconnectSocialAccountResult {
	public sealed record Disconnected(SocialAccount Account) : DisconnectSocialAccountResult;

	public sealed record NotFound() : DisconnectSocialAccountResult;
}

public abstract record SetSocialAccountProjectsResult {
	public sealed record Applied(
		SocialAccount Account,
		int AttachedCount,
		int DetachedCount
	) : SetSocialAccountProjectsResult;

	public sealed record NotFound() : SetSocialAccountProjectsResult;

	public sealed record InvalidProject(Guid ProjectId) : SetSocialAccountProjectsResult;
}

public abstract record SetSocialAccountVisibilityResult {
	public sealed record Applied(SocialAccount Account) : SetSocialAccountVisibilityResult;

	public sealed record NotFound() : SetSocialAccountVisibilityResult;

	/// <summary>Only Mastodon and Pixelfed posts have a visibility.</summary>
	public sealed record Unsupported(SocialProvider Provider) : SetSocialAccountVisibilityResult;
}

public record SocialAccountListItem {
	public required Guid Id { get; init; }
	public required string Provider { get; init; }
	public required string ExternalAccountId { get; init; }
	public required string DisplayHandle { get; init; }
	public required string Status { get; init; }
	public required string CredentialType { get; init; }
	public required DateTime? LastSuccessAt { get; init; }
	public required string? LastError { get; init; }
	public required IReadOnlyList<Guid> ProjectIds { get; init; }
	/// <summary>public | unlisted | private: who sees posts published to the account (#2186).</summary>
	public required string DefaultVisibility { get; init; }
	/// <summary>native | aggregator: how we reach the platform account (#2343).</summary>
	public required string DeliveryRoute { get; init; }
	/// <summary>The aggregator wire kind, when the account was imported through one.</summary>
	public required string? AggregatorKind { get; init; }
}

/// <summary>
/// One row of the needs-reconnect banner payload: the account's identity, its
/// typed provider, and the sanitised human-readable cause it broke (Epic C §5;
/// transparent-failure product rule).
/// </summary>
public sealed record SocialAccountNeedsReconnectItem(
	Guid Id,
	string DisplayHandle,
	SocialProvider Provider,
	string? LastError
);

/// <summary>
/// Wire formatters for the social-accounts slice: snake_case multi-word wire values
/// per the API contract naming split (no collapsed lowercase).
/// </summary>
public static class SocialAccountWire {
	public static string FormatStatus(SocialAccountStatus status) {
		return status switch {
			SocialAccountStatus.Active => "active",
			SocialAccountStatus.NeedsReconnect => "needs_reconnect",
			SocialAccountStatus.Revoked => "revoked",
			_ => throw new ArgumentOutOfRangeException(nameof(status), status, "Unhandled SocialAccountStatus"),
		};
	}

	public static string FormatCredentialType(SocialCredentialType type) {
		return type switch {
			SocialCredentialType.AppPassword => "app_password",
			SocialCredentialType.OAuth => "oauth",
			SocialCredentialType.WebhookUrl => "webhook_url",
			SocialCredentialType.Aggregated => "aggregated",
			_ => throw new ArgumentOutOfRangeException(nameof(type), type, "Unhandled SocialCredentialType"),
		};
	}

	public static string FormatVisibility(SocialPostVisibility visibility) {
		return visibility switch {
			SocialPostVisibility.Public => "public",
			SocialPostVisibility.Unlisted => "unlisted",
			SocialPostVisibility.Private => "private",
			_ => throw new ArgumentOutOfRangeException(nameof(visibility), visibility, "Unhandled SocialPostVisibility"),
		};
	}

	/// <summary>The visibility for a wire word, or null when it is not one of ours.</summary>
	public static SocialPostVisibility? ParseVisibility(string? wire) {
		return wire switch {
			"public" => SocialPostVisibility.Public,
			"unlisted" => SocialPostVisibility.Unlisted,
			"private" => SocialPostVisibility.Private,
			_ => null,
		};
	}

	/// <summary>The provider's display name for plain-words causes ("Discord", not "discord_webhook").</summary>
	public static string FormatProviderLabel(SocialProvider provider) {
		return provider switch {
			SocialProvider.Bluesky => "Bluesky",
			SocialProvider.Mastodon => "Mastodon",
			SocialProvider.Pixelfed => "Pixelfed",
			SocialProvider.DiscordWebhook => "Discord",
			SocialProvider.Facebook => "Facebook",
			SocialProvider.Instagram => "Instagram",
			_ => throw new ArgumentOutOfRangeException(nameof(provider), provider, "Unhandled SocialProvider"),
		};
	}

	public static string FormatProvider(SocialProvider provider) {
		return provider switch {
			SocialProvider.Bluesky => "bluesky",
			SocialProvider.Mastodon => "mastodon",
			SocialProvider.Pixelfed => "pixelfed",
			SocialProvider.DiscordWebhook => "discord_webhook",
			SocialProvider.Facebook => "facebook",
			SocialProvider.Instagram => "instagram",
			_ => throw new ArgumentOutOfRangeException(nameof(provider), provider, "Unhandled SocialProvider"),
		};
	}

	/// <summary>The provider a wire word names, or null when it is not one of ours.</summary>
	public static SocialProvider? ParseProvider(string? wire) {
		foreach (var provider in Enum.GetValues<SocialProvider>()) {
			if (string.Equals(SocialAccountWire.FormatProvider(provider), wire, StringComparison.Ordinal)) {
				return provider;
			}
		}

		return null;
	}
}

/// <summary>
/// Domain service for social account operations.
/// Methods added here MUST use their tenantId parameter
/// (enforced by SocialAccountArchitecture.Spec).
/// </summary>
public sealed class SocialAccountService {
	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly IBlueskyClient _Bluesky;

	public SocialAccountService(
		AppDbContext db,
		ICredentialProtector protector,
		IBlueskyClient bluesky
	) {
		this._Db = db;
		this._Protector = protector;
		this._Bluesky = bluesky;
	}

	public async Task<SocialAccount?> FindByExternalAccountAsync(
		SocialProvider provider,
		string externalAccountId,
		CancellationToken ct = default
	) {
		return await this._Db.SocialAccount
			.Where(a => a.Provider == provider
				&& a.ExternalAccountId == externalAccountId
				&& !a.IsDeleted)
			.FirstOrDefaultAsync(ct);
	}

	// ── Find (keyset list with optional project visibility filter) ────────────

	public async Task<FindSocialAccountsResult> FindForTenantAsync(
		FindSocialAccountsArgs args,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var cursor = args.Cursor;
		var effectiveLimit = args.Limit
			?? AppEnvironment.Instance.PAGINATION_DEFAULT_LIMIT;
		var effectiveSortOrder = args.SortOrder ?? SortOrder.Desc;
		var effectiveSortId = args.SortId ?? FindSocialAccountsArgs.DefaultSortId;

		var sortFieldHandlers =
			new Dictionary<string, CursorSortFieldHandler<SocialAccount>>(
				StringComparer.OrdinalIgnoreCase
			) {
				["created_at"] = CursorSortFieldHandlerFactory.Create<SocialAccount, DateTime, Guid?>(
					cursorLookupQuery: () => this._Db.SocialAccount
						.AsNoTracking()
						.Where(a => !a.IsDeleted),
					keySelector: a => a.CreatedAt,
					idSelector: a => a.Id,
					cancellationToken
				),
				["updated_at"] = CursorSortFieldHandlerFactory.Create<SocialAccount, DateTime, Guid?>(
					cursorLookupQuery: () => this._Db.SocialAccount
						.AsNoTracking()
						.Where(a => !a.IsDeleted),
					keySelector: a => a.UpdatedAt,
					idSelector: a => a.Id,
					cancellationToken
				),
			};

		if (!sortFieldHandlers.TryGetValue(
			effectiveSortId, out CursorSortFieldHandler<SocialAccount>? handler
		)) {
			return new FindSocialAccountsResult.InvalidSortId(effectiveSortId);
		}

		IQueryable<SocialAccount> query =
			from a in this._Db.SocialAccount.AsNoTracking()
			where !a.IsDeleted
			select a;

		if (cursor != Guid.Empty) {
			var cursorValue = await handler.GetCursorValue(cursor);
			if (cursorValue is null) {
				return new FindSocialAccountsResult.CursorNotFound(
					cursor.ToString()
				);
			}

			query = handler.ApplyFilter(
				query,
				cursorValue,
				effectiveSortOrder == SortOrder.Asc
			);
		}

		var orderedQuery = handler.ApplyOrdering(
			query,
			effectiveSortOrder == SortOrder.Asc
		);

		// Visibility (spec §2): when filtering by project, unattached accounts are
		// visible everywhere and attached ones only in their projects. Filter before
		// paging so an attached-to-X account never leaks into a Y-filtered page;
		// documented tradeoff (plan Task 3): correctness over deep-cursor stability.
		List<SocialAccount> results;
		if (args.ProjectId.HasValue) {
			var projectId = args.ProjectId.Value;
			var candidates = await orderedQuery
				.ToListAsync(cancellationToken);
			// Links must be loaded BEFORE VisibleIn runs: with AsNoTracking the
			// Projects navigation is otherwise empty and every account would look
			// unattached (visible everywhere) — a cross-project leak.
			await this._LoadProjectLinksAsync(candidates, cancellationToken);
			results = candidates
				.Where(a => VisibleIn.Visible(a, projectId))
				.Take(effectiveLimit + 1)
				.ToList();
		} else {
			results = await orderedQuery
				.Take(effectiveLimit + 1)
				.ToListAsync(cancellationToken);
			await this._LoadProjectLinksAsync(results, cancellationToken);
		}

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last().GetRequiredId().ToString();
		}

		var items = results.Select(SocialAccountService.ToListItem).ToList();

		return new FindSocialAccountsResult.Success(
			new CursorPaginatedResult<SocialAccountListItem> {
				Data = items,
				NextCursor = nextCursor,
			}
		);
	}

	public async Task<SocialAccount?> GetByIdForTenantAsync(
		Guid id,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		return await (
			from a in this._Db.SocialAccount.AsNoTracking()
			where a.Id == id && !a.IsDeleted
			select a
		).FirstOrDefaultAsync(cancellationToken);
	}

	// ── Needs-reconnect listing (C4 banner data path) ─────────────────────────

	public async Task<IReadOnlyList<SocialAccountNeedsReconnectItem>>
		FindNeedsReconnectAccountsAsync(CancellationToken cancellationToken) {
		this._Db.RequireTenantScope();
		var accounts = await (
			from a in this._Db.SocialAccount.AsNoTracking()
			where !a.IsDeleted
				&& a.Status == SocialAccountStatus.NeedsReconnect
			orderby a.DisplayHandle
			select a
		).ToListAsync(cancellationToken);

		return accounts
			.Select(a => new SocialAccountNeedsReconnectItem(
				a.GetRequiredId(),
				a.DisplayHandle,
				a.Provider,
				a.LastError
			))
			.ToList();
	}

	// ── Connect / reconnect / disconnect ──────────────────────────────────────

	public async Task<ConnectSocialAccountResult> ConnectForTenantAsync(
		Guid tenantId,
		string identifier,
		string appPassword,
		CancellationToken cancellationToken = default
	) {
		var opened = await this._Bluesky.CreateSessionAsync(
			new BlueskyCredentials(identifier.Trim(), appPassword),
			cancellationToken
		);

		if (opened is BlueskySessionResult.AccountFailure refused) {
			// Bluesky refusal → nothing stored (spec §6): return the cause only.
			return new ConnectSocialAccountResult.Refused(refused.Reason);
		}

		if (opened is BlueskySessionResult.Transient) {
			return new ConnectSocialAccountResult.Unreachable();
		}

		var success = (BlueskySessionResult.Success)opened;
		var did = success.Identity.Did;
		var handle = success.Identity.Handle;

		var existing = await this.FindByExternalAccountAsync(
			SocialProvider.Bluesky, did, cancellationToken
		);

		if (existing is not null && existing.Status == SocialAccountStatus.Active) {
			return new ConnectSocialAccountResult.Connected(existing, true);
		}

		if (existing is not null) {
			// Same DID reconnecting after disconnect/needs-reconnect: replace the
			// secret and reactivate. The blob is write-only from here on.
			existing.ProtectedCredentials = this._Protector.Protect(
				appPassword, SocialProvider.Bluesky
			);
			existing.DisplayHandle = handle;
			existing.Status = SocialAccountStatus.Active;
			existing.LastError = null;
			existing.LastSuccessAt = DateTime.UtcNow;
			await this._Db.SaveChangesAsync(cancellationToken);
			return new ConnectSocialAccountResult.Connected(existing, false);
		}

		var account = new SocialAccount {
			TenantId = tenantId,
			Provider = SocialProvider.Bluesky,
			ExternalAccountId = did,
			DisplayHandle = handle,
			CredentialType = SocialCredentialType.AppPassword,
			ProtectedCredentials = this._Protector.Protect(
				appPassword, SocialProvider.Bluesky
			),
			Status = SocialAccountStatus.Active,
			LastSuccessAt = DateTime.UtcNow,
		};
		await this._Db.SocialAccount.AddAsync(account, cancellationToken);
		await this._Db.SaveChangesAsync(cancellationToken);

		return new ConnectSocialAccountResult.Connected(account, false);
	}

	public async Task<ReconnectSocialAccountResult> ReconnectForTenantAsync(
		Guid socialAccountId,
		string appPassword,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var account = await (
			from a in this._Db.SocialAccount
			where a.Id == socialAccountId
				&& !a.IsDeleted
			select a
		).FirstOrDefaultAsync(cancellationToken);

		if (account is null) {
			return new ReconnectSocialAccountResult.NotFound();
		}

		// Spec §3: a revoked account cannot be reconnected — connecting a different
		// account requires reassigning paused posts by hand; surface 404 semantics.
		if (account.Status == SocialAccountStatus.Revoked) {
			return new ReconnectSocialAccountResult.NotFound();
		}

		// An app password only reconnects a Bluesky account; a Mastodon account
		// reconnects through its OAuth flow (#2174).
		if (account.Provider != SocialProvider.Bluesky) {
			return new ReconnectSocialAccountResult.NotFound();
		}

		var opened = await this._Bluesky.CreateSessionAsync(
			new BlueskyCredentials(account.DisplayHandle, appPassword),
			cancellationToken
		);

		if (opened is BlueskySessionResult.AccountFailure refused) {
			return new ReconnectSocialAccountResult.Refused(refused.Reason);
		}

		if (opened is BlueskySessionResult.Transient) {
			return new ReconnectSocialAccountResult.Unreachable();
		}

		var success = (BlueskySessionResult.Success)opened;
		account.ProtectedCredentials = this._Protector.Protect(
			appPassword, SocialProvider.Bluesky
		);
		account.DisplayHandle = success.Identity.Handle;
		account.Status = SocialAccountStatus.Active;
		account.LastError = null;
		account.LastSuccessAt = DateTime.UtcNow;
		await this._Db.SaveChangesAsync(cancellationToken);

		return new ReconnectSocialAccountResult.Reconnected(account);
	}

	public async Task<DisconnectSocialAccountResult> DisconnectForTenantAsync(
		Guid socialAccountId,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var account = await (
			from a in this._Db.SocialAccount
			where a.Id == socialAccountId
				&& !a.IsDeleted
			select a
		).FirstOrDefaultAsync(cancellationToken);

		if (account is null) {
			return new DisconnectSocialAccountResult.NotFound();
		}

		// Revoked + secret erased (spec §3); history stays (soft delete untouched).
		account.Status = SocialAccountStatus.Revoked;
		account.ProtectedCredentials = string.Empty;
		account.LastError = null;
		await this._Db.SaveChangesAsync(cancellationToken);

		return new DisconnectSocialAccountResult.Disconnected(account);
	}

	// ── Project attachments (replace-all, empty set = visible everywhere) ─────

	public async Task<SetSocialAccountProjectsResult> SetProjectsForTenantAsync(
		Guid socialAccountId,
		IReadOnlyList<Guid> projectIds,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var account = await (
			from a in this._Db.SocialAccount
			where a.Id == socialAccountId
				&& !a.IsDeleted
			select a
		).FirstOrDefaultAsync(cancellationToken);

		if (account is null) {
			return new SetSocialAccountProjectsResult.NotFound();
		}

		var distinctIds = projectIds.Distinct().ToList();

		// Every requested id must be one of this tenant's live projects.
		var tenantProjectIds = await (
			from p in this._Db.Project.AsNoTracking()
			where !p.IsDeleted
			select p.Id
		).ToListAsync(cancellationToken);
		var knownProjectIds = tenantProjectIds.ToHashSet();
		var unknown = distinctIds.FirstOrDefault(
			id => !knownProjectIds.Contains(id)
		);
		if (unknown != Guid.Empty) {
			return new SetSocialAccountProjectsResult.InvalidProject(unknown);
		}

		var links = await (
			from l in this._Db.SocialAccountProject
			where l.SocialAccountId == socialAccountId
			select l
		).ToListAsync(cancellationToken);
		var current = links.Select(l => l.ProjectId).ToHashSet();

		var toAdd = distinctIds.Where(id => !current.Contains(id)).ToList();
		var toRemove = links.Where(l => !distinctIds.Contains(l.ProjectId)).ToList();

		foreach (var id in toAdd) {
			await this._Db.SocialAccountProject.AddAsync(new SocialAccountProject {
				SocialAccountId = socialAccountId,
				ProjectId = id,
			}, cancellationToken);
		}
		this._Db.SocialAccountProject.RemoveRange(toRemove);
		await this._Db.SaveChangesAsync(cancellationToken);

		return new SetSocialAccountProjectsResult.Applied(
			account,
			toAdd.Count,
			toRemove.Count
		);
	}

	// ── Default visibility (Mastodon / Pixelfed, #2186) ───────────────────────

	public async Task<SetSocialAccountVisibilityResult> SetDefaultVisibilityForTenantAsync(
		Guid socialAccountId,
		SocialPostVisibility visibility,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var account = await (
			from a in this._Db.SocialAccount
			where a.Id == socialAccountId
				&& !a.IsDeleted
			select a
		).FirstOrDefaultAsync(cancellationToken);

		if (account is null) {
			return new SetSocialAccountVisibilityResult.NotFound();
		}

		if (account.Provider is not (SocialProvider.Mastodon or SocialProvider.Pixelfed)) {
			return new SetSocialAccountVisibilityResult.Unsupported(account.Provider);
		}

		account.DefaultVisibility = visibility;
		await this._Db.SaveChangesAsync(cancellationToken);
		return new SetSocialAccountVisibilityResult.Applied(account);
	}

	// ── helpers ────────────────────────────────────────────────────────────────

	private async Task _LoadProjectLinksAsync(
		List<SocialAccount> accounts,
		CancellationToken cancellationToken
	) {
		if (accounts.Count == 0) {
			return;
		}

		var ids = accounts.Select(a => a.Id).ToList();
		var links = await (
			from l in this._Db.SocialAccountProject.AsNoTracking()
			where ids.Contains(l.SocialAccountId)
			select l
		).ToListAsync(cancellationToken);

		var byAccount = links.GroupBy(l => l.SocialAccountId)
			.ToDictionary(g => g.Key, g => g.ToList());
		foreach (var account in accounts) {
			account.Projects = byAccount.TryGetValue(
				account.GetRequiredId(), out var value
			) ? value : [];
		}
	}

	internal static SocialAccountListItem ToListItem(SocialAccount account) {
		return new SocialAccountListItem {
			Id = account.GetRequiredId(),
			// The literal used to be "bluesky" here while the two neighbouring
			// fields already went through SocialAccountWire — so the ONE field
			// naming the provider was the one that ignored it. A second provider
			// would have been listed as Bluesky, and nothing would have said so.
			Provider = SocialAccountWire.FormatProvider(account.Provider),
			ExternalAccountId = account.ExternalAccountId,
			DisplayHandle = account.DisplayHandle,
			Status = SocialAccountWire.FormatStatus(account.Status),
			CredentialType = SocialAccountWire.FormatCredentialType(
				account.CredentialType
			),
			LastSuccessAt = account.LastSuccessAt,
			LastError = account.LastError,
			ProjectIds = account.Projects
				.Select(p => p.ProjectId)
				.OrderBy(id => id)
				.ToList(),
			DefaultVisibility = SocialAccountWire.FormatVisibility(account.DefaultVisibility),
			DeliveryRoute = DeliveryRouteWire.Format(account.DeliveryRoute),
			AggregatorKind = account.AggregatorKind is { } kind
				? Modules.Aggregators.Ports.AggregatorKindWire.Format(kind)
				: null,
		};
	}
}
