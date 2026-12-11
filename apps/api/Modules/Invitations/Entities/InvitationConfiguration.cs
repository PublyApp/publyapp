using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Invitations.Entities;

public sealed class InvitationConfiguration : IEntityTypeConfiguration<Invitation> {
	public void Configure(EntityTypeBuilder<Invitation> builder) {
		builder.ToTable("invitations");

		builder.Property(invitation => invitation.Email).HasColumnName("email");
		builder.Property(invitation => invitation.Scope).HasColumnName("scope");
		builder.Property(invitation => invitation.TenantId).HasColumnName("tenant_id");
		builder.Property(invitation => invitation.ProjectId).HasColumnName("project_id");
		builder.Property(invitation => invitation.Token).HasColumnName("token");
		builder.Property(invitation => invitation.ExpiresAt).HasColumnName("expires_at");
		builder.Property(invitation => invitation.Status).HasColumnName("status");
		builder.Property(invitation => invitation.AcceptedAt).HasColumnName("accepted_at");
		builder.Property(invitation => invitation.RevokedAt).HasColumnName("revoked_at");
		builder.Property(invitation => invitation.InvitedByUserId).HasColumnName("invited_by_user_id");

		// Derived convenience list over InvitationRoles, never a column.
		builder.Ignore(invitation => invitation.RoleIds);

		builder.HasIndex(invitation => new { invitation.Email, invitation.Scope, invitation.Status });
		builder.HasIndex(invitation => invitation.InvitedByUserId);
		builder.HasIndex(invitation => invitation.ExpiresAt);
		builder.HasIndex(invitation => new { invitation.TenantId, invitation.Scope });
		builder.HasIndex(invitation => invitation.Token).IsUnique();

		// Database-level invitation scope constraints
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Invitation_Staff_Constraints",
			"(scope = 0 AND tenant_id IS NULL AND project_id IS NULL) OR scope != 0"
		));

		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Invitation_Tenant_Constraints",
			"(scope = 1 AND tenant_id IS NOT NULL AND project_id IS NULL) OR scope != 1"
		));

		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Invitation_Project_Constraints",
			"(scope = 2 AND tenant_id IS NOT NULL AND project_id IS NOT NULL) OR scope != 2"
		));

		// Expired is derived from Pending + ExpiresAt, so only persisted lifecycle states are allowed.
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Invitation_Status",
			"status IN (0, 1, 2)"
		));
	}
}
