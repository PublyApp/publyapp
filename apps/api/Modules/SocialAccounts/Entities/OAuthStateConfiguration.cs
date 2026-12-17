using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public sealed class OAuthStateConfiguration : IEntityTypeConfiguration<OAuthState> {
	public void Configure(EntityTypeBuilder<OAuthState> builder) {
		builder.ToTable("oauth_states");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.UserId).HasColumnName("user_id");
		builder.Property(entity => entity.StateHash).HasColumnName("state_hash");
		builder.Property(entity => entity.Provider).HasColumnName("provider");
		builder.Property(entity => entity.InstanceHost).HasColumnName("instance_host");
		builder.Property(entity => entity.ProtectedCodeVerifier).HasColumnName("protected_code_verifier");
		builder.Property(entity => entity.ReconnectSocialAccountId).HasColumnName("reconnect_social_account_id");
		builder.Property(entity => entity.ExpiresAt).HasColumnName("expires_at");
		builder.Property(entity => entity.ConsumedAt).HasColumnName("consumed_at");
		builder
			.HasIndex(state => state.StateHash)
			.IsUnique()
			.HasDatabaseName("ux_oauth_states_state_hash");

		builder
			.Property(state => state.Provider)
			.HasDefaultValue(SocialProvider.Mastodon)
			.HasSentinel(SocialProvider.Mastodon);

		builder
			.HasOne(state => state.Tenant)
			.WithMany()
			.HasForeignKey(state => state.TenantId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
