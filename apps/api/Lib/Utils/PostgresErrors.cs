using Microsoft.EntityFrameworkCore;

using Npgsql;

namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// Recognizes the PostgreSQL failures services translate into a domain outcome.
/// </summary>
public static class PostgresErrors {
	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation (SQLSTATE 23505),
	/// optionally narrowed to one table and/or one constraint name.
	/// </summary>
	public static bool IsUniqueViolation(
		DbUpdateException exception,
		string? tableName = null,
		string? constraintName = null
	) {
		return exception.InnerException is PostgresException postgresException
			&& PostgresErrors.IsUniqueViolation(postgresException, tableName, constraintName);
	}

	/// <summary>
	/// True when <paramref name="exception"/> is a unique violation (SQLSTATE 23505),
	/// optionally narrowed to one table and/or one constraint name.
	/// </summary>
	public static bool IsUniqueViolation(
		PostgresException exception,
		string? tableName = null,
		string? constraintName = null
	) {
		return exception.SqlState == PostgresErrorCodes.UniqueViolation
			&& PostgresErrors._MatchesWhenGiven(
				exception.TableName, tableName, StringComparison.OrdinalIgnoreCase
			)
			&& PostgresErrors._MatchesWhenGiven(
				exception.ConstraintName, constraintName, StringComparison.Ordinal
			);
	}

	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation on one of the exact
	/// constraint names: a natural-key filter, so any other unique index must propagate.
	/// </summary>
	public static bool IsUniqueViolation(
		DbUpdateException exception,
		IReadOnlySet<string> constraintNames
	) {
		return exception.InnerException is PostgresException {
			SqlState: PostgresErrorCodes.UniqueViolation,
			ConstraintName: not null
		} postgresException
			&& constraintNames.Contains(postgresException.ConstraintName);
	}

	private static bool _MatchesWhenGiven(
		string? actual,
		string? expected,
		StringComparison comparison
	) {
		return expected is null || string.Equals(actual, expected, comparison);
	}
}
