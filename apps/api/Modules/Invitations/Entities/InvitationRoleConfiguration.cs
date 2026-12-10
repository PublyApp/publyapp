using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Invitations.Entities;

public sealed class InvitationRoleConfiguration : IEntityTypeConfiguration<InvitationRole> {
	public void Configure(EntityTypeBuilder<InvitationRole> builder) {
		builder.ToTable("invitation_roles");

		builder.Property(entity => entity.InvitationId).HasColumnName("invitation_id");
		builder.Property(entity => entity.RoleId).HasColumnName("role_id");
		builder.Property(entity => entity.CreatedAt).HasColumnName("created_at");
		builder.Property(entity => entity.UpdatedAt).HasColumnName("updated_at");

		// Configure InvitationRole junction table
		builder.HasKey(entity => new { entity.InvitationId, entity.RoleId });

		builder
			.HasOne(entity => entity.Invitation)
			.WithMany(invitation => invitation.InvitationRoles)
			.HasForeignKey(entity => entity.InvitationId)
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasOne(entity => entity.Role)
			.WithMany()
			.HasForeignKey(entity => entity.RoleId)
			.OnDelete(DeleteBehavior.Restrict);
	}
}
