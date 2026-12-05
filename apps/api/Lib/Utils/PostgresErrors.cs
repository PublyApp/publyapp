using Microsoft.EntityFrameworkCore;

using Npgsql;

namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// Recognizes the PostgreSQL failures services translate into a domain outcome.
/// </summary>
public static class PostgresErrors {
	public static bool IsUniqueViolation(DbUpdateException exception, string tableName) {
		return exception.InnerException is PostgresException {
			SqlState: PostgresErrorCodes.UniqueViolation
		} postgresException
			&& postgresException.TableName is not null
			&& postgresException.TableName.Equals(tableName, StringComparison.OrdinalIgnoreCase);
	}
}
