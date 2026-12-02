using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public sealed class SocialAccountConfiguration : IEntityTypeConfiguration<SocialAccount> {
	public void Configure(EntityTypeBuilder<SocialAccount> builder) {
		builder.ToTable(table => {
			table.HasCheckConstraint("CK_SocialAccount_Status", "status IN (10, 20, 30)");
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
