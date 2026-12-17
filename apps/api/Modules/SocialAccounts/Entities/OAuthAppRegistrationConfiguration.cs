using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public sealed class OAuthAppRegistrationConfiguration : IEntityTypeConfiguration<OAuthAppRegistration> {
	public void Configure(EntityTypeBuilder<OAuthAppRegistration> builder) {
		builder.ToTable("oauth_app_registrations");
		builder.Property(entity => entity.Host).HasColumnName("host");
		builder.Property(entity => entity.Provider).HasColumnName("provider");
		builder.Property(entity => entity.ClientId).HasColumnName("client_id");
		builder.Property(entity => entity.ProtectedClientSecret).HasColumnName("protected_client_secret");
		builder.Property(entity => entity.Scopes).HasColumnName("scopes");
		builder.Property(entity => entity.RegisteredByTenantId).HasColumnName("registered_by_tenant_id");
		builder.Property(entity => entity.RegisteredAt).HasColumnName("registered_at");
		builder.Property(entity => entity.RedirectUri).HasColumnName("redirect_uri");
		builder
			.Property(registration => registration.Provider)
			.HasDefaultValue(SocialProvider.Mastodon)
			.HasSentinel(SocialProvider.Mastodon);

		builder
			.HasIndex(registration => new { registration.RegisteredByTenantId, registration.RegisteredAt })
			.HasDatabaseName("ix_oauth_app_registrations_registered_by_tenant");

		builder
			.HasIndex(registration => new { registration.Host, registration.Provider })
			.IsUnique()
			.HasFilter("is_deleted = false")
			.HasDatabaseName("ux_oauth_app_registrations_live_host");
	}
}
