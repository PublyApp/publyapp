using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Projects.Entities;

public sealed class ProjectConfiguration : IEntityTypeConfiguration<Project> {
	public void Configure(EntityTypeBuilder<Project> builder) {
		builder.ToTable("projects");
		builder.HasIndex(entity => new { entity.TenantId, entity.Name }).IsUnique();
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.Name).HasColumnName("name");
		builder.Property(entity => entity.Description).HasColumnName("description");
		builder.Property(entity => entity.BrandIdentity).HasColumnName("brand_identity");
		builder.Property(entity => entity.Status).HasColumnName("status");

		// Project status is lifecycle state, not soft-delete state. Deleted rows use BaseAttributes.
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Project_Status",
			"status IN (10, 20)"
		));
	}
}
