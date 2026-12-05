using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using Npgsql;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class PostgresErrorsSpec {
	private static DbUpdateException _Wrap(Exception innerException) {
		return new DbUpdateException("update failed", innerException);
	}

	private static PostgresException _PostgresUniqueViolation(
		string? tableName = null,
		string? constraintName = null
	) {
		return new PostgresException(
			"duplicate key value violates unique constraint",
			"ERROR",
			"ERROR",
			PostgresErrorCodes.UniqueViolation,
			tableName: tableName,
			constraintName: constraintName
		);
	}

	private static DbUpdateException _UniqueViolation(
		string? tableName = null,
		string? constraintName = null
	) {
		return PostgresErrorsSpec._Wrap(
			PostgresErrorsSpec._PostgresUniqueViolation(tableName, constraintName)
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

	[Fact]
	public void ItShouldAcceptAnyUniqueViolationWhenNoNarrowingIsGiven() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("anything", "any_constraint")
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectAnotherSqlStateWhenNoNarrowingIsGiven() {
		var exception = PostgresErrorsSpec._Wrap(
			new PostgresException("deadlock", "ERROR", "ERROR", "40P01")
		);

		PostgresErrors.IsUniqueViolation(exception).Should().BeFalse();
	}

	[Fact]
	public void ItShouldAcceptUniqueViolationOnTheExpectedConstraint() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications", "ux_publications_post_account"),
			constraintName: "ux_publications_post_account"
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationOnAnotherConstraint() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications", "ix_publications_post_id"),
			constraintName: "ux_publications_post_account"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationWithoutAConstraintName() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications"),
			constraintName: "ux_publications_post_account"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldMatchConstraintNamesCaseSensitively() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications", "ux_publications_post_account"),
			constraintName: "UX_PUBLICATIONS_POST_ACCOUNT"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRequireBothTableAndConstraintWhenBothAreGiven() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications", "ux_publications_post_account"),
			"renditions",
			"ux_publications_post_account"
		).Should().BeFalse();

		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("publications", "ux_publications_post_account"),
			"publications",
			"ux_publications_post_account"
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldAcceptUniqueViolationOnAnyExpectedConstraint() {
		IReadOnlySet<string> expected = new HashSet<string> {
			"ux_user_accounts_staff_active",
			"ux_user_accounts_tenant_active",
			"ux_user_accounts_project_active",
		};

		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("user_accounts", "ux_user_accounts_tenant_active"),
			expected
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationOutsideTheExpectedConstraints() {
		IReadOnlySet<string> expected = new HashSet<string> {
			"ux_user_accounts_staff_active",
			"ux_user_accounts_tenant_active",
		};

		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("user_accounts", "ix_user_accounts_created_at"),
			expected
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectUniqueViolationWithoutAConstraintNameForAConstraintSet() {
		IReadOnlySet<string> expected = new HashSet<string> {
			"ux_user_accounts_staff_active",
		};

		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._UniqueViolation("user_accounts"),
			expected
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectAnotherSqlStateForAConstraintSet() {
		IReadOnlySet<string> expected = new HashSet<string> {
			"ux_user_accounts_staff_active",
		};
		var exception = PostgresErrorsSpec._Wrap(
			new PostgresException(
				"foreign key violation",
				"ERROR",
				"ERROR",
				"23503",
				tableName: "user_accounts",
				constraintName: "ux_user_accounts_staff_active"
			)
		);

		PostgresErrors.IsUniqueViolation(exception, expected).Should().BeFalse();
	}

	[Fact]
	public void ItShouldAcceptUniqueViolationFromAPostgresException() {
		PostgresErrors.IsUniqueViolation(
			PostgresErrorsSpec._PostgresUniqueViolation("user_accounts")
		).Should().BeTrue();
	}

	[Fact]
	public void ItShouldNarrowAPostgresExceptionToTheExpectedConstraint() {
		var exception = PostgresErrorsSpec._PostgresUniqueViolation(
			"publications", "ux_publications_post_account"
		);

		PostgresErrors.IsUniqueViolation(
			exception, constraintName: "ux_publications_post_account"
		).Should().BeTrue();
		PostgresErrors.IsUniqueViolation(
			exception, constraintName: "ux_renditions_publication_id"
		).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRejectAnotherSqlStateFromAPostgresException() {
		var exception = new PostgresException("foreign key violation", "ERROR", "ERROR", "23503");

		PostgresErrors.IsUniqueViolation(exception).Should().BeFalse();
	}
}
