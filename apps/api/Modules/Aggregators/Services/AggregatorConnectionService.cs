using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Services;

public abstract record SaveAggregatorKeyResult {
	public sealed record Saved(AggregatorConnection Connection) : SaveAggregatorKeyResult;

	public sealed record Rejected(string Cause) : SaveAggregatorKeyResult;

	public sealed record Unreachable(string Cause) : SaveAggregatorKeyResult;
}

public abstract record TestAggregatorKeyResult {
	public sealed record Checked(AggregatorConnection Connection) : TestAggregatorKeyResult;

	public sealed record NotFound() : TestAggregatorKeyResult;

	public sealed record Unreachable(string Cause) : TestAggregatorKeyResult;
}

public sealed record AggregatorListItem(
	AggregatorKind Kind,
	AggregatorMetadata Metadata,
	AggregatorConnection? Connection
);

/// <summary>One account the aggregator lists, with the four facts the import drawer needs.</summary>
public sealed record AggregatorAccountItem(
	string AggregatorAccountId,
	string Provider,
	string Handle,
	string? AvatarUrl,
	bool Supported,
	bool AlreadyImported,
	[property: System.Text.Json.Serialization.JsonIgnore] AggregatorAccountHealth State
) {
	/// <summary>usable | needs_reconnection | cannot_post.</summary>
	public string Health { get { return AggregatorAccountHealthWire.Format(this.State); } }
}

public abstract record ListAggregatorAccountsResult {
	public sealed record Success(IReadOnlyList<AggregatorAccountItem> Accounts)
		: ListAggregatorAccountsResult;

	public sealed record NotFound() : ListAggregatorAccountsResult;

	public sealed record Rejected(string Cause) : ListAggregatorAccountsResult;

	public sealed record Unreachable(string Cause) : ListAggregatorAccountsResult;
}

public abstract record ImportAggregatorAccountsResult {
	public sealed record Imported(IReadOnlyList<ImportedAccount> Accounts)
		: ImportAggregatorAccountsResult;

	public sealed record NotFound() : ImportAggregatorAccountsResult;

	public sealed record Rejected(string Cause) : ImportAggregatorAccountsResult;

	public sealed record Unreachable(string Cause) : ImportAggregatorAccountsResult;

	/// <summary>Not in the organisation's own list, or a platform that cannot publish yet.</summary>
	public sealed record NotImportable(IReadOnlyList<string> AggregatorAccountIds)
		: ImportAggregatorAccountsResult;

	/// <summary>The operator switched this platform off: same refusal as a native connection.</summary>
	public sealed record Disabled(SocialProvider Provider) : ImportAggregatorAccountsResult;

	/// <summary>Already connected directly: the aggregator route never replaces it silently.</summary>
	public sealed record Conflict(IReadOnlyList<string> AggregatorAccountIds)
		: ImportAggregatorAccountsResult;
}

/// <summary>
/// Save / test / remove the tenant's aggregator key and list its accounts. The key is
/// checked with the aggregator BEFORE it is stored, encrypted at write, and decrypted
/// only for ONE call (<see cref="TestAsync"/>, <see cref="ListAccountsAsync"/>).
/// The publish path reads and flags keys through <c>IAggregatorKeyStore</c>, never here.
/// Registered manually (not a <c>[Service]</c>): a flow that talks to adapters.
/// </summary>
public sealed class AggregatorConnectionService {
	private const int _HintLength = 4;

	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public AggregatorConnectionService(
		AppDbContext db,
		ICredentialProtector protector,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._Db = db;
		this._Protector = protector;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	public static string PurposeFor(AggregatorKind kind) {
		return $"aggregator-{AggregatorKindWire.Format(kind)}-v1";
	}

	public async Task<IReadOnlyList<AggregatorListItem>> FindAsync(CancellationToken cancellationToken) {
		this._Db.RequireTenantScope();
		var connections = await this._Db.AggregatorConnection
			.AsNoTracking()
			.Where(c => !c.IsDeleted)
			.ToListAsync(cancellationToken);
		return [.. this._Adapters.Values
			.OrderBy(adapter => adapter.Kind)
			.Select(adapter => new AggregatorListItem(
				adapter.Kind,
				adapter.Describe(),
				connections.FirstOrDefault(c => c.Kind == adapter.Kind)
			))];
	}

	public bool IsKnown(AggregatorKind kind) {
		return this._Adapters.ContainsKey(kind);
	}

	public async Task<SaveAggregatorKeyResult> SaveAsync(
		AggregatorKind kind,
		string apiKey,
		CancellationToken cancellationToken
	) {
		var tenantId = this._ScopedTenantId();
		var check = await this._Adapters[kind].CheckKeyAsync(apiKey, cancellationToken);
		if (check is KeyCheck.Rejected rejected) {
			return new SaveAggregatorKeyResult.Rejected(rejected.Cause);
		}

		if (check is KeyCheck.Unreachable unreachable) {
			return new SaveAggregatorKeyResult.Unreachable(unreachable.Cause);
		}

		if (check is not KeyCheck.Valid) {
			throw new InvalidOperationException($"Unexpected key check result: {check}");
		}

		var connection = await this._FindAsync(kind, cancellationToken);
		if (connection is null) {
			connection = new AggregatorConnection {
				TenantId = tenantId,
				Kind = kind,
				ProtectedApiKey = string.Empty,
				KeyHint = string.Empty,
			};
			this._Db.AggregatorConnection.Add(connection);
		}

		if (AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind) != apiKey) {
			// Whoever held the old key could read the webhook secret: it stops working at once. A
			// delivery already on its way is refused and the safety read settles its post.
			connection.ProtectedWebhookSecret = null;
		}

		connection.ProtectedApiKey = this._Protector.Protect(apiKey, AggregatorConnectionService.PurposeFor(kind));
		connection.KeyHint = apiKey[Math.Max(0, apiKey.Length - AggregatorConnectionService._HintLength)..];
		connection.Status = AggregatorConnectionStatus.Active;
		connection.LastCheckedAt = DateTime.UtcNow;
		connection.LastError = null;
		await this._Db.SaveChangesAsync(cancellationToken);
		return new SaveAggregatorKeyResult.Saved(connection);
	}

	public async Task<TestAggregatorKeyResult> TestAsync(
		AggregatorKind kind,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var connection = await this._FindAsync(kind, cancellationToken);
		if (connection is null) {
			return new TestAggregatorKeyResult.NotFound();
		}

		var plaintext = AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind);
		var check = plaintext is not null
			? await this._Adapters[kind].CheckKeyAsync(plaintext, cancellationToken)
			: new KeyCheck.Rejected(AggregatorKeyCipher.UnreadableCause);
		if (check is KeyCheck.Unreachable unreachable) {
			return new TestAggregatorKeyResult.Unreachable(unreachable.Cause);
		}

		var rejected = check as KeyCheck.Rejected;
		await AggregatorConnectionStatusWriter.SetStatusAsync(
			this._Db,
			kind,
			connection.Id,
			connection.ProtectedApiKey,
			rejected is not null ? AggregatorConnectionStatus.Invalid : AggregatorConnectionStatus.Active,
			rejected?.Cause,
			cancellationToken
		);
		// The conditional write bypasses the tracker: show the row as it now stands.
		await this._Db.Entry(connection).ReloadAsync(cancellationToken);
		return new TestAggregatorKeyResult.Checked(connection);
	}

	/// <summary>
	/// Lists the organisation's platform accounts as the aggregator sees them. A missing
	/// key is its own answer; a refused key is reported, never stored.
	/// </summary>
	public async Task<ListAggregatorAccountsResult> ListAccountsAsync(
		AggregatorKind kind,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var connection = await this._FindAsync(kind, cancellationToken);
		if (connection is null) {
			return new ListAggregatorAccountsResult.NotFound();
		}

		var plaintext = AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind);
		if (plaintext is null) {
			return new ListAggregatorAccountsResult.Rejected(
				AggregatorKeyCipher.UnreadableCause
			);
		}

		var listed = await this._Adapters[kind].ListAccountsAsync(plaintext, cancellationToken);
		switch (listed) {
			case ListedAccounts.Rejected rejected:
				return new ListAggregatorAccountsResult.Rejected(rejected.Cause);
			case ListedAccounts.Unreachable unreachable:
				return new ListAggregatorAccountsResult.Unreachable(unreachable.Cause);
			case ListedAccounts.Malformed malformed:
				return new ListAggregatorAccountsResult.Unreachable(malformed.Cause);
			case ListedAccounts.Success success:
				return new ListAggregatorAccountsResult.Success(
					await this._EnrichAsync(kind, success.Accounts, cancellationToken)
				);
			default:
				throw new InvalidOperationException(
					$"Unhandled ListedAccounts kind '{listed.GetType().Name}'."
				);
		}
	}

	/// <summary>
	/// Imports the chosen accounts as social accounts delivered through the aggregator. Every
	/// id is re-checked against the organisation's OWN live list (never trusted from the
	/// client), and a platform that cannot publish yet is refused. Re-import refreshes.
	/// </summary>
	public async Task<ImportAggregatorAccountsResult> ImportAccountsAsync(
		AggregatorKind kind,
		IReadOnlyList<string> aggregatorAccountIds,
		Func<SocialProvider, bool> isProviderEnabled,
		Func<Guid, Task> resumeRevivedAccount,
		CancellationToken cancellationToken
	) {
		var tenantId = this._ScopedTenantId();
		var listed = await this.ListAccountsAsync(kind, cancellationToken);
		if (listed is not ListAggregatorAccountsResult.Success success) {
			return listed switch {
				ListAggregatorAccountsResult.NotFound => new ImportAggregatorAccountsResult.NotFound(),
				ListAggregatorAccountsResult.Rejected rejected
					=> new ImportAggregatorAccountsResult.Rejected(rejected.Cause),
				_ => new ImportAggregatorAccountsResult.Unreachable(
					((ListAggregatorAccountsResult.Unreachable)listed).Cause
				),
			};
		}

		var wanted = aggregatorAccountIds.Distinct(StringComparer.Ordinal).ToList();
		var chosen = success.Accounts
			.Where(account => account.Supported && wanted.Contains(account.AggregatorAccountId))
			.Select(account => new ChosenAggregatorAccount(
				account.AggregatorAccountId,
				SocialAccountWire.ParseProvider(account.Provider).GetValueOrDefault(),
				account.Handle,
				account.State
			))
			.ToList();
		var missing = wanted.Where(id => chosen.All(pick => pick.AggregatorAccountId != id)).ToList();
		if (missing.Count > 0) {
			return new ImportAggregatorAccountsResult.NotImportable(missing);
		}

		if (chosen.Find(pick => !isProviderEnabled(pick.Provider)) is { } disabled) {
			return new ImportAggregatorAccountsResult.Disabled(disabled.Provider);
		}

		// After the aggregator call, never during it: the activation of a repaired account and the
		// resume of its paused posts commit together, so a failed resume leaves the account
		// needing reconnection and the next re-sync does both again.
		await using var transaction = await this._Db.Database.BeginTransactionAsync(cancellationToken);
		var upsert = await AggregatorAccountImporter.UpsertAsync(
			this._Db, tenantId, kind, chosen, cancellationToken
		);
		if (upsert is not UpsertImportResult.Done done) {
			return new ImportAggregatorAccountsResult.Conflict(
				((UpsertImportResult.Conflict)upsert).AggregatorAccountIds
			);
		}

		foreach (var revived in done.Accounts.Where(item => item.Revived)) {
			await resumeRevivedAccount(revived.Account.GetRequiredId());
		}

		await transaction.CommitAsync(cancellationToken);
		return new ImportAggregatorAccountsResult.Imported(done.Accounts);
	}

	private async Task<IReadOnlyList<AggregatorAccountItem>> _EnrichAsync(
		AggregatorKind kind,
		IReadOnlyList<ListedAccount> listed,
		CancellationToken cancellationToken
	) {
		var imported = await this._Db.SocialAccount.AsNoTracking()
			.Where(account => account.AggregatorKind == kind
				&& account.AggregatorAccountId != null
				&& account.Status != SocialAccountStatus.Revoked
				&& !account.IsDeleted)
			.Select(account => account.AggregatorAccountId)
			.ToListAsync(cancellationToken);
		var known = imported.Where(id => id is not null).ToHashSet(StringComparer.Ordinal);
		return [.. listed.Select(account => new AggregatorAccountItem(
			account.AggregatorAccountId,
			account.Platform,
			account.Handle,
			account.AvatarUrl,
			Supported: SocialAccountWire.ParseProvider(account.Platform) is { } provider
				&& EnabledAggregatedPlatforms.Platforms.Contains(provider),
			AlreadyImported: known.Contains(account.AggregatorAccountId),
			State: account.Health
		))];
	}

	/// <summary>Soft-deletes the row and erases the encrypted key. False when there was none.</summary>
	public async Task<bool> RemoveAsync(
		AggregatorKind kind,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var connection = await this._FindAsync(kind, cancellationToken);
		if (connection is null) {
			return false;
		}

		connection.ProtectedApiKey = string.Empty;
		connection.ProtectedWebhookSecret = null;
		connection.IsDeleted = true;
		connection.DeletedAt = DateTime.UtcNow;
		await this._Db.SaveChangesAsync(cancellationToken);
		return true;
	}

	private Task<AggregatorConnection?> _FindAsync(
		AggregatorKind kind,
		CancellationToken cancellationToken
	) {
		return this._Db.AggregatorConnection.FirstOrDefaultAsync(
			c => c.Kind == kind && !c.IsDeleted,
			cancellationToken
		);
	}

	// RequireTenantScope throws when there is none, so the id is always set past it.
	private Guid _ScopedTenantId() {
		this._Db.RequireTenantScope();
		return this._Db.TenantId.GetValueOrDefault();
	}
}
