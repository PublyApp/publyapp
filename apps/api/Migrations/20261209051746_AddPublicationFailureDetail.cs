using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class AddPublicationFailureDetail : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications");

        migrationBuilder.AddColumn<int>(
            name: "failure_image",
            table: "publications",
            type: "integer",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "failure_segment",
            table: "publications",
            type: "integer",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "failure_segment_total",
            table: "publications",
            type: "integer",
            nullable: true);

        migrationBuilder.AddCheckConstraint(
            name: "CK_Publication_FailureDetail",
            table: "publications",
            sql: "(failure_segment IS NULL OR failure_segment >= 1) AND (failure_segment_total IS NULL OR failure_segment_total >= 1) AND (failure_image IS NULL OR failure_image >= 1)");

        migrationBuilder.AddCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications",
            sql: "failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "CK_Publication_FailureDetail",
            table: "publications");

        migrationBuilder.DropCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications");

        migrationBuilder.DropColumn(
            name: "failure_image",
            table: "publications");

        migrationBuilder.DropColumn(
            name: "failure_segment",
            table: "publications");

        migrationBuilder.DropColumn(
            name: "failure_segment_total",
            table: "publications");

        // Reasons 7-12 do not exist before this migration: clear them so the narrower check can be added back.
        migrationBuilder.Sql("UPDATE publications SET failure_reason = NULL WHERE failure_reason > 6;");

        migrationBuilder.AddCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications",
            sql: "failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6)");
    }
}
