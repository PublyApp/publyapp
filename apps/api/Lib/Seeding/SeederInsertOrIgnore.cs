using System.Data;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Utils;

namespace PublyApp.Api.Lib.Seeding;

/// <summary>
/// Runs one seeder insert-or-ignore block: inside a serializable transaction when the
/// seeder owns it (a migration may already have opened one), tolerating only a unique
/// violation as "someone else inserted the same natural key first". The unique violation
/// is handed to <c>onUniqueViolation</c> after the rollback, so each seeder chooses between
/// logging the duplicate and failing fast.
/// </summary>
public static class SeederInsertOrIgnore {
	/// <summary>
	/// Runs <paramref name="writeAndSave"/> and then <paramref name="logSeeded"/>. A unique
	/// violation is rolled back and delegated to <paramref name="onUniqueViolation"/>;
	/// rethrowing from that delegate aborts the seed (the transaction is already rolled back).
	/// </summary>
	public static async Task RunAsync(
		AppDbContext dbContext,
		Func<Task> writeAndSave,
		Action logSeeded,
		Func<DbUpdateException, Task> onUniqueViolation,
		CancellationToken cancellationToken = default
	) {
		if (dbContext.Database.CurrentTransaction is not null) {
			try {
				await writeAndSave();
				logSeeded();
			} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolation(ex)) {
				await onUniqueViolation(ex);
			}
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
			await onUniqueViolation(ex);
		} catch (Exception) {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	/// <summary>Logs the duplicate and carries on as if the insert had been skipped.</summary>
	public static Func<DbUpdateException, Task> LogAndIgnore(Action<DbUpdateException> logDuplicate) {
		return exception => {
			logDuplicate(exception);
			return Task.CompletedTask;
		};
	}

	/// <summary>Rethrows the duplicate so the seed aborts; the transaction is already rolled back.</summary>
	public static Func<DbUpdateException, Task> Rethrow {
		get {
			return static exception => Task.FromException(exception);
		}
	}
}
