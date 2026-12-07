using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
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

/// <summary>One account the aggregator lists, with the two facts the import drawer needs.</summary>
public sealed record AggregatorAccountItem(
	string AggregatorAccountId,
	string Provider,
	string Handle,
	string? AvatarUrl,
	bool Supported,
	bool AlreadyImported
);

public abstract record ListAggregatorAccountsResult {
	public sealed record Success(IReadOnlyList<AggregatorAccountItem> Accounts)
		: ListAggregatorAccountsResult;

	public sealed record NotFound() : ListAggregatorAccountsResult;

	public sealed record Rejected(string Cause) : ListAggregatorAccountsResult;

	public sealed record Unreachable(string Cause) : ListAggregatorAccountsResult;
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
	private const string _UnreadableCause = "The stored key can no longer be read. Paste it again.";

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

		var plaintext = this._Unprotect(connection, kind);
		var check = plaintext is not null
			? await this._Adapters[kind].CheckKeyAsync(plaintext, cancellationToken)
			: new KeyCheck.Rejected(AggregatorConnectionService._UnreadableCause);
		if (check is KeyCheck.Unreachable unreachable) {
			return new TestAggregatorKeyResult.Unreachable(unreachable.Cause);
		}

		connection.LastCheckedAt = DateTime.UtcNow;
		connection.Status = check is KeyCheck.Rejected
			? AggregatorConnectionStatus.Invalid
			: AggregatorConnectionStatus.Active;
		connection.LastError = (check as KeyCheck.Rejected)?.Cause;
		await this._Db.SaveChangesAsync(cancellationToken);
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

		var plaintext = this._Unprotect(connection, kind);
		if (plaintext is null) {
			return new ListAggregatorAccountsResult.Rejected(
				AggregatorConnectionService._UnreadableCause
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

	private async Task<IReadOnlyList<AggregatorAccountItem>> _EnrichAsync(
		AggregatorKind kind,
		IReadOnlyList<ListedAccount> listed,
		CancellationToken cancellationToken
	) {
		var imported = await this._Db.SocialAccount.AsNoTracking()
			.Where(account => account.AggregatorKind == kind
				&& account.AggregatorAccountId != null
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
			AlreadyImported: known.Contains(account.AggregatorAccountId)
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
		connection.IsDeleted = true;
		connection.DeletedAt = DateTime.UtcNow;
		await this._Db.SaveChangesAsync(cancellationToken);
		return true;
	}

	// ONE unprotect-and-check for the three readers: a failed decrypt is never a usable key.
	private string? _Unprotect(AggregatorConnection connection, AggregatorKind kind) {
		var key = this._Protector.Unprotect(
			connection.ProtectedApiKey, AggregatorConnectionService.PurposeFor(kind)
		);
		return key.Outcome == UnprotectOutcome.Ok ? key.Plaintext : null;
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
