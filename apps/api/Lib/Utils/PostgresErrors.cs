using Microsoft.EntityFrameworkCore;

using Npgsql;

namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// Recognizes the PostgreSQL failures services translate into a domain outcome.
/// </summary>
public static class PostgresErrors {
	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation (SQLSTATE 23505).
	/// </summary>
	public static bool IsUniqueViolation(DbUpdateException exception) {
		return exception.InnerException is PostgresException postgresException
			&& PostgresErrors.IsUniqueViolation(postgresException);
	}

	/// <summary>
	/// True when <paramref name="exception"/> is a unique violation (SQLSTATE 23505).
	/// </summary>
	public static bool IsUniqueViolation(PostgresException exception) {
		return exception.SqlState == PostgresErrorCodes.UniqueViolation;
	}

	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation on
	/// <paramref name="tableName"/> (case-insensitive).
	/// </summary>
	public static bool IsUniqueViolationOnTable(
		DbUpdateException exception,
		string tableName
	) {
		return exception.InnerException is PostgresException postgresException
			&& PostgresErrors.IsUniqueViolationOnTable(postgresException, tableName);
	}

	/// <summary>
	/// True when <paramref name="exception"/> is a unique violation on
	/// <paramref name="tableName"/> (case-insensitive).
	/// </summary>
	public static bool IsUniqueViolationOnTable(
		PostgresException exception,
		string tableName
	) {
		return exception.SqlState == PostgresErrorCodes.UniqueViolation
			&& string.Equals(exception.TableName, tableName, StringComparison.OrdinalIgnoreCase);
	}

	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation on exactly
	/// <paramref name="constraintName"/> (ordinal, case-sensitive).
	/// </summary>
	public static bool IsUniqueViolationOnConstraint(
		DbUpdateException exception,
		string constraintName
	) {
		return exception.InnerException is PostgresException postgresException
			&& PostgresErrors.IsUniqueViolationOnConstraint(postgresException, constraintName);
	}

	/// <summary>
	/// True when <paramref name="exception"/> is a unique violation on exactly
	/// <paramref name="constraintName"/> (ordinal, case-sensitive).
	/// </summary>
	public static bool IsUniqueViolationOnConstraint(
		PostgresException exception,
		string constraintName
	) {
		return exception.SqlState == PostgresErrorCodes.UniqueViolation
			&& string.Equals(exception.ConstraintName, constraintName, StringComparison.Ordinal);
	}

	/// <summary>
	/// True when <paramref name="exception"/> wraps a unique violation on one of the exact
	/// constraint names: a natural-key filter, so any other unique index must propagate.
	/// </summary>
	public static bool IsUniqueViolationOnConstraint(
		DbUpdateException exception,
		IReadOnlySet<string> constraintNames
	) {
		return exception.InnerException is PostgresException {
			SqlState: PostgresErrorCodes.UniqueViolation,
			ConstraintName: not null
		} postgresException
			&& constraintNames.Contains(postgresException.ConstraintName);
	}
}
