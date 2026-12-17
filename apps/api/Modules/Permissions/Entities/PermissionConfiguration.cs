using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Permissions.Entities;

public sealed class PermissionConfiguration : IEntityTypeConfiguration<Permission> {
	public void Configure(EntityTypeBuilder<Permission> builder) {
		builder.ToTable("permissions");
		builder.HasKey(entity => entity.Key);
		builder.Property(entity => entity.Key).HasColumnName("key");
		builder.Property(entity => entity.Scope).HasColumnName("scope");
		builder.Ignore(entity => entity.Translations);
		builder.Property(entity => entity.CreatedAt).HasColumnName("created_at");
		builder.Property(entity => entity.UpdatedAt).HasColumnName("updated_at");
		builder.Property(entity => entity.IsDeleted).HasColumnName("is_deleted");
		builder.Property(entity => entity.DeletedAt).HasColumnName("deleted_at");

		// Database-level permission key prefix constraints
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Permission_Staff_Key_Prefix",
			"(scope = 0 AND key LIKE 'staff.%') OR scope != 0"
		));
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Permission_Tenant_Key_Prefix",
			"(scope = 1 AND key LIKE 'tenant.%') OR scope != 1"
		));
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Permission_Project_Key_Prefix",
			"(scope = 2 AND key LIKE 'project.%') OR scope != 2"
		));

		// Translations is runtime-only, explicitly exclude from mapping
		builder.Ignore(permission => permission.Translations);
	}
}
