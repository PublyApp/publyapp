using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Publishing.Entities;

public sealed class PublicationConfiguration : IEntityTypeConfiguration<Publication> {
	public void Configure(EntityTypeBuilder<Publication> builder) {
		builder.ToTable("publications");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.PostId).HasColumnName("post_id");
		builder.Property(entity => entity.SocialAccountId).HasColumnName("social_account_id");
		builder.Property(entity => entity.Status).HasColumnName("status");
		builder.Property(entity => entity.ScheduledAtUtc).HasColumnName("scheduled_at_utc");
		builder.Property(entity => entity.ScheduledTimeZone).HasColumnName("scheduled_time_zone");
		builder.Property(entity => entity.ExternalRecordId).HasColumnName("external_record_id");
		builder.Property(entity => entity.ExternalUrl).HasColumnName("external_url");
		builder.Property(entity => entity.LastError).HasColumnName("last_error");
		builder.Property(entity => entity.FailureCategory).HasColumnName("failure_category");
		builder.Property(entity => entity.FailureReason).HasColumnName("failure_reason");
		builder.Property(entity => entity.Attempts).HasColumnName("attempts");
		builder.Property(entity => entity.DeliveryRoute).HasColumnName("delivery_route");
		builder.Property(entity => entity.AggregatorKind).HasColumnName("aggregator_kind");
		builder.Property(entity => entity.AggregatorConnectionId).HasColumnName("aggregator_connection_id");
		builder.Property(entity => entity.AggregatorPostId).HasColumnName("aggregator_post_id");
		builder.Property(entity => entity.IdempotencyKey).HasColumnName("idempotency_key");
		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Publication_Status",
			"status IN (10, 20, 30, 40, 50)"
		));

		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Publication_FailureCategory",
			"failure_category IS NULL OR failure_category IN (1, 2, 3, 4, 5, 6)"
		));

		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Publication_FailureReason",
			"failure_reason IS NULL OR failure_reason IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14)"
		));

		builder.ToTable(table => table.HasCheckConstraint(
			"CK_Publication_FailureDetail",
			"(failure_segment IS NULL OR failure_segment >= 1) "
				+ "AND (failure_segment_total IS NULL OR failure_segment_total >= 1) "
				+ "AND (failure_image IS NULL OR failure_image >= 1)"
		));

		// One ACTIVE delivery per (post, account). Partial so a cancelled-and-recreated
		// pair is free again (soft-deleted rows leave the constraint), and so a
		// TERMINAL FAILED row frees the pair for a fresh attempt (round-2 MEDIUM fix:
		// a failed publish-now must be re-issuable, not locked forever — the failed
		// row stays as history). Published rows KEEP occupying the pair: the remote
		// record exists and a second delivery would double-post. Status literals are
		// pinned by CK_Publication_Status (40 = Failed).
		builder
			.HasIndex(publication => new { publication.PostId, publication.SocialAccountId })
			.IsUnique()
			.HasDatabaseName("ux_publications_post_account")
			.HasFilter("is_deleted = false AND status <> 40");

		// Due-scan claim path (D3): scheduled work ordered by instant.
		builder
			.HasIndex(publication => new { publication.Status, publication.ScheduledAtUtc })
			.HasDatabaseName("ix_publications_status_scheduled_at");

		// Tenant queue/calendar lists: keyset pagination by (instant, id) in one tenant.
		builder
			.HasIndex(publication => new {
				publication.TenantId,
				publication.ScheduledAtUtc,
				publication.Id
			})
			.HasDatabaseName("ix_publications_tenant_scheduled_at_id");

		// Webhook correlation (#2343): the aggregator post id is looked up per tenant,
		// never by scanning the whole table.
		builder
			.HasIndex(publication => new { publication.TenantId, publication.AggregatorPostId })
			.HasDatabaseName("ix_publications_tenant_aggregator_post")
			.HasFilter("aggregator_post_id IS NOT NULL");

		// Failure detail numbers (#2653); columns named here, not on the entity.
		builder.Property(publication => publication.FailureSegment).HasColumnName("failure_segment");
		builder.Property(publication => publication.FailureSegmentTotal).HasColumnName("failure_segment_total");
		builder.Property(publication => publication.FailureImage).HasColumnName("failure_image");

		// Schedule value object columns: the zone label stays bounded to the same
		// limit the PublicationSchedule.Create validator enforces.
		builder
			.Property(publication => publication.ScheduledTimeZone)
			.HasMaxLength(PublicationSchedule.MaxTimeZoneLength);

		builder
			.HasOne(publication => publication.Tenant)
			.WithMany()
			.HasForeignKey(publication => publication.TenantId)
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasOne(publication => publication.Post)
			.WithMany()
			.HasForeignKey(publication => publication.PostId)
			.OnDelete(DeleteBehavior.Cascade);

		// History survives an account disconnect; accounts are never hard-deleted
		// today, so restrict keeps a dangling publication impossible.
		builder
			.HasOne(publication => publication.SocialAccount)
			.WithMany()
			.HasForeignKey(publication => publication.SocialAccountId)
			.OnDelete(DeleteBehavior.Restrict);
	}
}
