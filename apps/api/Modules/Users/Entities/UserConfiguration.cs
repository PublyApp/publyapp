using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Users.Entities;

public sealed class UserConfiguration : IEntityTypeConfiguration<User> {
	public void Configure(EntityTypeBuilder<User> builder) {
		builder.ToTable("users");
		builder.HasIndex(entity => entity.Email).IsUnique();
		builder.Property(entity => entity.LastName).HasColumnName("last_name");
		builder.Property(entity => entity.FirstName).HasColumnName("first_name");
		builder.Property(entity => entity.Email).HasColumnName("email");
		builder.Property(entity => entity.Password).HasColumnName("password");
		builder.Property(entity => entity.AvatarUrl).HasColumnName("avatar_url");
		builder.Property(entity => entity.Status).HasColumnName("status");
		builder.Property(entity => entity.IsVerified).HasColumnName("is_verified");
		builder.Property(entity => entity.EmailVerifyToken).HasColumnName("email_verify_token");
		builder.Property(entity => entity.EmailVerifyTokenExpiresAt).HasColumnName("email_verify_token_expires_at");
		builder.Property(entity => entity.PasswordResetToken).HasColumnName("password_reset_token");
		builder.Property(entity => entity.PasswordResetTokenExpiresAt).HasColumnName("password_reset_token_expires_at");
		builder.Property(entity => entity.LastSignInAt).HasColumnName("last_sign_in_at");

		builder.ToTable(table => {
			table.HasCheckConstraint("CK_User_Email_Lowercase", "email = LOWER(email)");
			// User onboarding is invitation-first; persisted identity states are active or suspended.
			table.HasCheckConstraint("CK_User_Status", "status IN (30, 40)");
		});

		builder
			.HasIndex(user => user.Email)
			.HasDatabaseName("ix_users_email_active")
			.HasFilter("\"is_deleted\" = false");
	}
}
