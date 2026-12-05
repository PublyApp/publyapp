using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using Npgsql;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class PostgresErrorsSpec {
	private static DbUpdateException _Wrap(Exception innerException) {
		return new DbUpdateException("update failed", innerException);
	}

	private static DbUpdateException _UniqueViolation(string? tableName) {
		return PostgresErrorsSpec._Wrap(
			new PostgresException(
				"duplicate key value violates unique constraint",
				"ERROR",
				"ERROR",
				"23505",
				tableName: tableName
			)
		);
	}

	[Fact]
	public void ItShouldAcceptUniqueViolationOnTheExpectedTable() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("user_accounts"),
			"user_accounts"
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldMatchTableNamesCaseInsensitively() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("user_accounts"),
			"USER_ACCOUNTS"
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationOnAnotherTable() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("tenants"),
			"user_accounts"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationWithoutATableName() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation(null),
			"user_accounts"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectAnotherSqlStateOnTheSameTable() {
		var exception = PostgresErrorsSpec._Wrap(
			new PostgresException(
				"foreign key violation",
				"ERROR",
				"ERROR",
				"23503",
				tableName: "user_accounts"
			)
		);

		PostgresErrors.IsUniqueViolation(exception, "user_accounts").Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectANonPostgresInnerException() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._Wrap(new InvalidOperationException("not postgres")),
			"user_accounts"
		).Should().BeFalse();
	}
}
