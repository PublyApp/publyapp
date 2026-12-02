using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddAggregatorDeliveryRoutes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "aggregator_account_id",
                table: "social_accounts",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "aggregator_kind",
                table: "social_accounts",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "delivery_route",
                table: "social_accounts",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<Guid>(
                name: "aggregator_connection_id",
                table: "publications",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "aggregator_kind",
                table: "publications",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "aggregator_post_id",
                table: "publications",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "delivery_route",
                table: "publications",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_social_accounts_tenant_aggregator_account",
                table: "social_accounts",
                columns: new[] { "tenant_id", "aggregator_kind", "aggregator_account_id" },
                unique: true,
                filter: "aggregator_account_id IS NOT NULL AND is_deleted = false");

            migrationBuilder.AddCheckConstraint(
                name: "CK_SocialAccount_DeliveryRoute",
                table: "social_accounts",
                sql: "delivery_route <> 1 OR (aggregator_kind IS NOT NULL AND aggregator_account_id IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "ix_publications_tenant_aggregator_post",
                table: "publications",
                columns: new[] { "tenant_id", "aggregator_post_id" },
                filter: "aggregator_post_id IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_social_accounts_tenant_aggregator_account",
                table: "social_accounts");

            migrationBuilder.DropCheckConstraint(
                name: "CK_SocialAccount_DeliveryRoute",
                table: "social_accounts");

            migrationBuilder.DropIndex(
                name: "ix_publications_tenant_aggregator_post",
                table: "publications");

            migrationBuilder.DropColumn(
                name: "aggregator_account_id",
                table: "social_accounts");

            migrationBuilder.DropColumn(
                name: "aggregator_kind",
                table: "social_accounts");

            migrationBuilder.DropColumn(
                name: "delivery_route",
                table: "social_accounts");

            migrationBuilder.DropColumn(
                name: "aggregator_connection_id",
                table: "publications");

            migrationBuilder.DropColumn(
                name: "aggregator_kind",
                table: "publications");

            migrationBuilder.DropColumn(
                name: "aggregator_post_id",
                table: "publications");

            migrationBuilder.DropColumn(
                name: "delivery_route",
                table: "publications");
        }
    }
}
