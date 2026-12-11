using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Users.Entities;

public sealed class UserAccountRoleConfiguration : IEntityTypeConfiguration<UserAccountRole> {
	public void Configure(EntityTypeBuilder<UserAccountRole> builder) {
		builder.ToTable("user_account_roles");
		builder.Property(entity => entity.UserAccountId).HasColumnName("user_account_id");
		builder.Property(entity => entity.RoleId).HasColumnName("role_id");
		builder.Property(entity => entity.CreatedAt).HasColumnName("created_at");
		builder.Property(entity => entity.UpdatedAt).HasColumnName("updated_at");

		// UserAccountRole mirrors the same active-state design. User/role assignment
		// history is tracked via audit logs, while this table stores current membership only.
		builder.HasKey(entity => new { entity.UserAccountId, entity.RoleId });

		builder
			.HasOne(entity => entity.UserAccount)
			.WithMany(account => account.UserAccountRoles)
			.HasForeignKey(entity => entity.UserAccountId)
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasOne(entity => entity.Role)
			.WithMany(role => role.UserAccountRoles)
			.HasForeignKey(entity => entity.RoleId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
