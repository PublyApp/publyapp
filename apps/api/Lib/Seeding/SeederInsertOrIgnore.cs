using System.Data;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Utils;

namespace PublyApp.Api.Lib.Seeding;

/// <summary>
/// Runs one seeder insert-or-ignore block: inside a serializable transaction when the
/// seeder owns it (a migration may already have opened one), tolerating only a unique
/// violation as "someone else inserted the same natural key first".
/// </summary>
public static class SeederInsertOrIgnore {
	public static async Task RunAsync(
		AppDbContext dbContext,
		Func<Task> writeAndSave,
		Action logSeeded,
		Action<DbUpdateException> logDuplicate,
		CancellationToken cancellationToken = default
	) {
		if (dbContext.Database.CurrentTransaction is not null) {
			await SeederInsertOrIgnore._WriteToleratingDuplicatesAsync(
				writeAndSave, logSeeded, logDuplicate
			);
			return;
		}

		await using var transaction = await dbContext.Database.BeginTransactionAsync(
			IsolationLevel.Serializable, cancellationToken
		);
		try {
			await writeAndSave();
			await transaction.CommitAsync(cancellationToken);
			logSeeded();
		} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolation(ex)) {
			await transaction.RollbackAsync(cancellationToken);
			logDuplicate(ex);
		} catch (Exception) {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	private static async Task _WriteToleratingDuplicatesAsync(
		Func<Task> writeAndSave,
		Action logSeeded,
		Action<DbUpdateException> logDuplicate
	) {
		try {
			await writeAndSave();
			logSeeded();
		} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolation(ex)) {
			logDuplicate(ex);
		}
	}
}
