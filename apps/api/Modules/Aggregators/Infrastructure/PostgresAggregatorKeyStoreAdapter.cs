using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.SocialAccounts.Lib;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Infrastructure;

/// <summary>
/// The persistence adapter behind <see cref="IAggregatorKeyStore"/>: one connection row
/// per read, decrypted for one call, and the refused key version flagged. Registered
/// manually next to the tenant CRUD service: it is the publish actor's seam, not CRUD.
/// </summary>
public sealed class PostgresAggregatorKeyStoreAdapter : IAggregatorKeyStore {
	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public PostgresAggregatorKeyStoreAdapter(
		AppDbContext db,
		ICredentialProtector protector,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._Db = db;
		this._Protector = protector;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	public async Task<AggregatorKeyResult> GetAsync(
		AggregatorKind kind,
		Guid? connectionId,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var name = this._Adapters[kind].Describe().DisplayName;
		var connection = await this._FindAsync(kind, connectionId, cancellationToken);
		if (connection is null) {
			return new AggregatorKeyResult.Unusable(connectionId is null
				? $"no {name} key is saved; add it in Integrations"
				: $"the {name} connection that sent this post is gone; no key can confirm it");
		}

		if (connection.Status == AggregatorConnectionStatus.Invalid) {
			return new AggregatorKeyResult.Unusable($"the {name} key was rejected; update it in Integrations");
		}

		var plaintext = AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind);
		return plaintext is not null
			? new AggregatorKeyResult.Found(
				plaintext, connection.GetRequiredId(), connection.ProtectedApiKey
			)
			: new AggregatorKeyResult.Unusable($"the stored {name} key can no longer be read; paste the key again");
	}

	public async Task<Guid?> CurrentConnectionIdAsync(
		AggregatorKind kind,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var connection = await this._FindAsync(kind, null, cancellationToken);
		// Absence stays null: Guid.Empty would read as "a connection sent this write".
		return connection?.Id;
	}

	public async Task FlagInvalidAsync(
		AggregatorKind kind,
		Guid? connectionId,
		string? protectedKey,
		string cause,
		CancellationToken cancellationToken
	) {
		this._Db.RequireTenantScope();
		var connection = await this._FindAsync(kind, connectionId, cancellationToken);
		if (connection is null
			|| (protectedKey is not null && connection.ProtectedApiKey != protectedKey)) {
			return;
		}
		connection.Status = AggregatorConnectionStatus.Invalid;
		connection.LastCheckedAt = DateTime.UtcNow;
		connection.LastError = LastErrorSanitiser.Sanitize(cause) ?? cause;
		await this._Db.SaveChangesAsync(cancellationToken);
	}

	private Task<AggregatorConnection?> _FindAsync(
		AggregatorKind kind,
		Guid? connectionId,
		CancellationToken cancellationToken
	) {
		return this._Db.AggregatorConnection.FirstOrDefaultAsync(
			c => c.Kind == kind
				&& !c.IsDeleted
				&& (connectionId == null || c.Id == connectionId),
			cancellationToken
		);
	}
}
