using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class AllowProviderNotSupportedFailureReason : Migration {
	/// <inheritdoc />
	protected override void Up(MigrationBuilder migrationBuilder) {
		migrationBuilder.DropCheckConstraint(
				name: "CK_Publication_FailureReason",
				table: "publications");

		migrationBuilder.AddCheckConstraint(
				name: "CK_Publication_FailureReason",
				table: "publications",
				sql: "failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13)");
	}

	/// <inheritdoc />
	protected override void Down(MigrationBuilder migrationBuilder) {
		migrationBuilder.DropCheckConstraint(
				name: "CK_Publication_FailureReason",
				table: "publications");

		// Reason 13 does not exist before this migration: clear it so the narrower check can be added back.
		migrationBuilder.Sql("UPDATE publications SET failure_reason = NULL WHERE failure_reason = 13;");

		migrationBuilder.AddCheckConstraint(
				name: "CK_Publication_FailureReason",
				table: "publications",
				sql: "failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)");
	}
}
