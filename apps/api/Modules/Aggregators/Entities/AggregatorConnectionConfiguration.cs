using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Aggregators.Entities;

public sealed class AggregatorConnectionConfiguration : IEntityTypeConfiguration<AggregatorConnection> {
	public void Configure(EntityTypeBuilder<AggregatorConnection> builder) {
		builder.ToTable("aggregator_connections");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.Kind).HasColumnName("aggregator_kind");
		builder.Property(entity => entity.ProtectedApiKey).HasColumnName("protected_api_key");
		builder.Property(entity => entity.KeyHint).HasColumnName("key_hint");
		builder.Property(entity => entity.Status).HasColumnName("status");
		builder.Property(entity => entity.LastCheckedAt).HasColumnName("last_checked_at");
		builder.Property(entity => entity.LastError).HasColumnName("last_error");
		builder.Property(entity => entity.ProtectedWebhookSecret).HasColumnName("protected_webhook_secret");
		builder.Property(entity => entity.AggregatorWebhookId).HasColumnName("aggregator_webhook_id");
		builder.Property(entity => entity.WebhookFailure).HasColumnName("webhook_failure");

		builder
			.HasIndex(connection => new { connection.TenantId, connection.Kind })
			.IsUnique()
			.HasFilter("is_deleted = false")
			.HasDatabaseName("ix_aggregator_connections_tenant_kind");

		builder
			.HasOne(connection => connection.Tenant)
			.WithMany()
			.HasForeignKey(connection => connection.TenantId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
