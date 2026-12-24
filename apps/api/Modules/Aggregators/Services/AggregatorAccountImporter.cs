using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.SocialAccounts.Entities;

namespace PublyApp.Api.Modules.Aggregators.Services;

/// <summary>An account the aggregator listed and the organisation chose, already checked as importable.</summary>
public sealed record ChosenAggregatorAccount(
	string AggregatorAccountId,
	SocialProvider Provider,
	string Handle,
	AggregatorAccountHealth Health
);

/// <summary>
/// One imported row, and whether this import created it (otherwise it was refreshed).
/// <paramref name="Revived"/>: an existing row that was NeedsReconnect or Revoked and is Active again.
/// </summary>
public sealed record ImportedAccount(SocialAccount Account, bool Created, bool Revived = false);

public abstract record UpsertImportResult {
	public sealed record Done(IReadOnlyList<ImportedAccount> Accounts) : UpsertImportResult;

	/// <summary>
	/// A row with the same provider and id is not delivered through this aggregator: nothing was
	/// changed. KNOWN GAP (#2343): the id compared is the aggregator's own, so a native Facebook
	/// page, which will carry the platform's page id, is not detected until the provider-plus-handle
	/// match of the spec exists. Unreachable today: no native Facebook connection yet.
	/// </summary>
	public sealed record Conflict(IReadOnlyList<string> AggregatorAccountIds) : UpsertImportResult;
}

/// <summary>
/// The ONE write of an import: one row per (tenant, aggregator, account), created or
/// refreshed, never duplicated. A concurrent import that wins the unique index turns our
/// insert into an update on the second pass.
/// </summary>
public static class AggregatorAccountImporter {
	public static async Task<UpsertImportResult> UpsertAsync(
		AppDbContext db,
		Guid tenantId,
		AggregatorKind kind,
		IReadOnlyList<ChosenAggregatorAccount> chosen,
		CancellationToken cancellationToken
	) {
		for (var attempt = 0; ; attempt++) {
			var (result, imported) = await AggregatorAccountImporter._StageAsync(
				db, tenantId, kind, chosen, cancellationToken
			);
			if (result is not null) {
				return result;
			}

			try {
				await db.SaveChangesAsync(cancellationToken);
				return new UpsertImportResult.Done(imported);
			} catch (DbUpdateException exception)
				when (attempt == 0 && PostgresErrors.IsUniqueViolation(exception)) {
				db.ChangeTracker.Clear();
			}
		}
	}

	// null = the account is usable; otherwise the reason it is stored as needing reconnection.
	private static SocialAccountFailureReason? _Unusable(AggregatorAccountHealth health) {
		return health switch {
			AggregatorAccountHealth.Usable => null,
			AggregatorAccountHealth.NeedsReconnection => SocialAccountFailureReason.AggregatorNeedsReconnection,
			AggregatorAccountHealth.CannotPost => SocialAccountFailureReason.AggregatorCannotPost,
			_ => throw new ArgumentOutOfRangeException(nameof(health), health, "Unhandled AggregatorAccountHealth"),
		};
	}

	private static async Task<(UpsertImportResult? Refusal, List<ImportedAccount> Staged)> _StageAsync(
		AppDbContext db,
		Guid tenantId,
		AggregatorKind kind,
		IReadOnlyList<ChosenAggregatorAccount> chosen,
		CancellationToken cancellationToken
	) {
		var ids = chosen.Select(account => account.AggregatorAccountId).ToList();
		// An imported row's external id is the aggregator's id (provisional, see the entity).
		var existing = await db.SocialAccount
			.Where(account => !account.IsDeleted && ids.Contains(account.ExternalAccountId))
			.ToListAsync(cancellationToken);
		var rows = chosen.Select(pick => (
			Pick: pick,
			Row: existing.FirstOrDefault(account => account.Provider == pick.Provider
				&& account.ExternalAccountId == pick.AggregatorAccountId)
		)).ToList();

		var conflicts = rows
			.Where(entry => entry.Row is { } row && !row.IsReachedThrough(kind))
			.Select(entry => entry.Pick.AggregatorAccountId)
			.ToList();
		if (conflicts.Count > 0) {
			return (new UpsertImportResult.Conflict(conflicts), []);
		}

		var now = DateTime.UtcNow;
		var staged = new List<ImportedAccount>();
		foreach (var (pick, row) in rows) {
			if (row is null) {
				var created = SocialAccount.ImportedFromAggregator(
					tenantId, pick.Provider, kind, pick.AggregatorAccountId, pick.Handle, now, AggregatorAccountImporter._Unusable(pick.Health)
				);
				db.SocialAccount.Add(created);
				staged.Add(new ImportedAccount(created, Created: true));
			} else {
				var wasActive = row.Status == SocialAccountStatus.Active;
				row.RefreshFromAggregator(pick.Handle, now, AggregatorAccountImporter._Unusable(pick.Health));
				staged.Add(new ImportedAccount(row, Created: false, Revived: !wasActive && row.Status == SocialAccountStatus.Active));
			}
		}

		return (null, staged);
	}
}
