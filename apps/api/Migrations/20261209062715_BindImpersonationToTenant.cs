using System;

using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PublyApp.Api.Migrations;

/// <inheritdoc />
public partial class BindImpersonationToTenant : Migration {
	/// <inheritdoc />
	protected override void Up(MigrationBuilder migrationBuilder) {
		migrationBuilder.AddColumn<Guid>(
				name: "impersonated_tenant_id",
				table: "sessions",
				type: "uuid",
				nullable: true);
	}

	/// <inheritdoc />
	protected override void Down(MigrationBuilder migrationBuilder) {
		migrationBuilder.DropColumn(
				name: "impersonated_tenant_id",
				table: "sessions");
	}
}
