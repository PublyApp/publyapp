using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public sealed class SocialAccountConfiguration : IEntityTypeConfiguration<SocialAccount> {
	public void Configure(EntityTypeBuilder<SocialAccount> builder) {
		builder.ToTable("social_accounts");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.Provider).HasColumnName("provider");
		builder.Property(entity => entity.ExternalAccountId).HasColumnName("external_account_id");
		builder.Property(entity => entity.DisplayHandle).HasColumnName("display_handle");
		builder.Property(entity => entity.CredentialType).HasColumnName("credential_type");
		builder.Property(entity => entity.ProtectedCredentials).HasColumnName("protected_credentials");
		builder.Property(entity => entity.Status).HasColumnName("status");
		builder.Property(entity => entity.LastSuccessAt).HasColumnName("last_success_at");
		builder.Property(entity => entity.LastError).HasColumnName("last_error");
		builder.Property(entity => entity.FailureReason).HasColumnName("failure_reason");
		builder.Property(entity => entity.CapabilityOverrides).HasColumnName("capability_overrides").HasColumnType("jsonb");
		builder.Property(entity => entity.CapabilityRefreshedAt).HasColumnName("capability_refreshed_at");
		builder.Property(entity => entity.DefaultVisibility).HasColumnName("default_visibility");
		builder.Property(entity => entity.DeliveryRoute).HasColumnName("delivery_route");
		builder.Property(entity => entity.AggregatorKind).HasColumnName("aggregator_kind");
		builder.Property(entity => entity.AggregatorAccountId).HasColumnName("aggregator_account_id");
		builder.Ignore(entity => entity.Projects);
		builder.ToTable(table => {
			table.HasCheckConstraint("CK_SocialAccount_Status", "status IN (10, 20, 30)");
			table.HasCheckConstraint(
				"CK_SocialAccount_FailureReason",
				"failure_reason IS NULL OR failure_reason IN (1, 2)"
			);
			table.HasCheckConstraint(
				"CK_SocialAccount_DefaultVisibility",
				"default_visibility IN (0, 1, 2)"
			);
			// An aggregated account must name its aggregator account; a native one may
			// keep a stale link (the retained "previously via" information).
			table.HasCheckConstraint(
				"CK_SocialAccount_DeliveryRoute",
				"delivery_route <> 1 OR (aggregator_kind IS NOT NULL AND aggregator_account_id IS NOT NULL)"
			);
		});

		builder
			.Property(account => account.DefaultVisibility)
			.HasDefaultValue(SocialPostVisibility.Public)
			.HasSentinel(SocialPostVisibility.Public);

		builder
			.HasIndex(account => new { account.TenantId, account.Provider, account.ExternalAccountId })
			.IsUnique()
			.HasFilter("is_deleted = false")
			.HasDatabaseName("ix_social_accounts_tenant_provider_external");

		// Concurrent imports of the same aggregator account must not duplicate a row.
		builder
			.HasIndex(account => new {
				account.TenantId,
				account.AggregatorKind,
				account.AggregatorAccountId,
			})
			.IsUnique()
			.HasFilter("aggregator_account_id IS NOT NULL AND is_deleted = false")
			.HasDatabaseName("ix_social_accounts_tenant_aggregator_account");

		builder
			.HasOne(account => account.Tenant)
			.WithMany()
			.HasForeignKey(account => account.TenantId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
