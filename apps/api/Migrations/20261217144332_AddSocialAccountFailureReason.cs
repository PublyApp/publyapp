using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class AddSocialAccountFailureReason : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "failure_reason",
            table: "social_accounts",
            type: "integer",
            nullable: true);

        migrationBuilder.AddCheckConstraint(
            name: "CK_SocialAccount_FailureReason",
            table: "social_accounts",
            sql: "failure_reason IS NULL OR failure_reason IN (1, 2)");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropCheckConstraint(
            name: "CK_SocialAccount_FailureReason",
            table: "social_accounts");

        migrationBuilder.DropColumn(
            name: "failure_reason",
            table: "social_accounts");
    }
}
