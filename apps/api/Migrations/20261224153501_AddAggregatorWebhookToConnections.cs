using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class AddAggregatorWebhookToConnections : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "aggregator_webhook_id",
            table: "aggregator_connections",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "protected_webhook_secret",
            table: "aggregator_connections",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "webhook_failure",
            table: "aggregator_connections",
            type: "integer",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "aggregator_webhook_id",
            table: "aggregator_connections");

        migrationBuilder.DropColumn(
            name: "protected_webhook_secret",
            table: "aggregator_connections");

        migrationBuilder.DropColumn(
            name: "webhook_failure",
            table: "aggregator_connections");
    }
}
