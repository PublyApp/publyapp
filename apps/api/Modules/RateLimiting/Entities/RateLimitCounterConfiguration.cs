using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.RateLimiting.Entities;

/// <summary>
/// Mapping for <see cref="RateLimitCounter"/>. The composite primary key
/// (policy_name, partition_key_hash, window_started_at) is the exact conflict
/// target of the atomic conditional UPSERT every acquisition executes; the window
/// index backs the housekeeping sweep that deletes lapsed windows.
/// </summary>
public sealed class RateLimitCounterConfiguration :
	IEntityTypeConfiguration<RateLimitCounter> {
	public void Configure(EntityTypeBuilder<RateLimitCounter> builder) {
		builder.ToTable("rate_limit_counters");
		builder.HasKey(entity => new { entity.PolicyName, entity.PartitionKeyHash, entity.WindowStartedAt });
		builder.Property(entity => entity.PolicyName).HasColumnName("policy_name");
		builder.Property(entity => entity.PartitionKeyHash).HasColumnName("partition_key_hash");
		builder.Property(entity => entity.WindowStartedAt).HasColumnName("window_started_at");
		builder.Property(entity => entity.PermitCount).HasColumnName("permit_count");

		builder.ToTable(table => {
			table.HasCheckConstraint(
				"CK_RateLimitCounters_PermitCount",
				"permit_count >= 0"
			);
		});

		builder
			.HasIndex(counter => counter.WindowStartedAt)
			.HasDatabaseName("ix_rate_limit_counters_window_started_at");
	}
}
