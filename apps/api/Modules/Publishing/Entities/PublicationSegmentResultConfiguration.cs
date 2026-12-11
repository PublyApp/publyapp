using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Publishing.Entities;

public sealed class PublicationSegmentResultConfiguration
	: IEntityTypeConfiguration<PublicationSegmentResult> {
	public void Configure(EntityTypeBuilder<PublicationSegmentResult> builder) {
		builder.ToTable("publication_segment_results");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.PublicationId).HasColumnName("publication_id");
		builder.Property(entity => entity.SegmentPosition).HasColumnName("segment_position");
		builder.Property(entity => entity.ExternalRecordId).HasColumnName("external_record_id");
		builder.Property(entity => entity.ExternalCid).HasColumnName("external_cid");
		builder.Property(entity => entity.ExternalUrl).HasColumnName("external_url");
		builder
			.HasIndex(result => new { result.PublicationId, result.SegmentPosition })
			.IsUnique()
			.HasDatabaseName("ux_publication_segment_results_live_position")
			.HasFilter("is_deleted = false");

		builder
			.HasOne<Publication>()
			.WithMany()
			.HasForeignKey(result => result.PublicationId)
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasOne(result => result.Tenant)
			.WithMany()
			.HasForeignKey(result => result.TenantId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
