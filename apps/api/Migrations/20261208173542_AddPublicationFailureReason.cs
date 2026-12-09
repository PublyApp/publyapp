using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class AddPublicationFailureReason : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "failure_reason",
            table: "publications",
            type: "integer",
            nullable: true);

        migrationBuilder.AddCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications",
            sql: "failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6)");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "CK_Publication_FailureReason",
            table: "publications");

        migrationBuilder.DropColumn(
            name: "failure_reason",
            table: "publications");
    }
}
