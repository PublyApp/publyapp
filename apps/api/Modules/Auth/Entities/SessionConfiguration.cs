using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Auth.Entities;

public sealed class SessionConfiguration : IEntityTypeConfiguration<Session> {
	public void Configure(EntityTypeBuilder<Session> builder) {
		builder.ToTable("sessions");

		builder.HasKey(session => session.Id);

		builder.Property(session => session.Id).HasColumnName("id");
		builder.Property(session => session.CreatedAt).HasColumnName("created_at");
		builder.Property(session => session.UpdatedAt).HasColumnName("updated_at");
		builder.Property(session => session.UserId).HasColumnName("user_id");
		builder.Property(session => session.Token).HasColumnName("token");
		builder.Property(session => session.ExpiresAt).HasColumnName("expires_at");
		builder.Property(session => session.IsImpersonation).HasColumnName("is_impersonation");
		builder.Property(session => session.ImpersonatingStaffUserId).HasColumnName("impersonating_staff_user_id");
		builder.Property(session => session.ImpersonationReason).HasColumnName("impersonation_reason");
		builder.Property(session => session.ImpersonationExpiresAt).HasColumnName("impersonation_expires_at");
		builder.Property(session => session.UserAgent)
			.HasColumnName("user_agent")
			.HasMaxLength(Session.UserAgentMaxLength);
		builder.Property(session => session.LastSeenAt).HasColumnName("last_seen_at");

		builder.HasIndex(session => session.Token).IsUnique();
		builder.HasIndex(session => new { session.ExpiresAt, session.Id }).HasDatabaseName("ix_sessions_expires_at_id");

		// Explicit relationships for Session -> User (two FKs to same principal)
		builder
			.Property(session => session.Id)
			.HasDefaultValueSql("uuidv7()");

		builder
			.Property(session => session.ImpersonatedTenantId)
			.HasColumnName("impersonated_tenant_id");

		builder
			.HasOne(session => session.User)
			.WithMany(user => user.Sessions)
			.HasForeignKey(session => session.UserId)
			.IsRequired();

		builder
			.HasOne(session => session.ImpersonatingStaffUser)
			.WithMany()
			.HasForeignKey(session => session.ImpersonatingStaffUserId)
			.OnDelete(DeleteBehavior.Restrict);
	}
}
