using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Posts.Entities;

public sealed class PostMediaAssetConfiguration : IEntityTypeConfiguration<PostMediaAsset> {
	public void Configure(EntityTypeBuilder<PostMediaAsset> builder) {
		builder.ToTable("post_media_assets");
		builder.Property(entity => entity.TenantId).HasColumnName("tenant_id");
		builder.Property(entity => entity.PostId).HasColumnName("post_id");
		builder.Property(entity => entity.Position).HasColumnName("position");
		builder.Property(entity => entity.RelativePath).HasColumnName("relative_path");
		builder.Property(entity => entity.ContentType).HasColumnName("content_type");
		builder.Property(entity => entity.AltText).HasColumnName("alt_text");
		builder.Property(entity => entity.WidthPx).HasColumnName("width_px");
		builder.Property(entity => entity.HeightPx).HasColumnName("height_px");
		builder.Property(entity => entity.SizeBytes).HasColumnName("size_bytes");
		builder.Property(entity => entity.UploadedByUserId).HasColumnName("uploaded_by_user_id");
		// Ordered images (#2170): positions are unique per post among live rows,
		// so two concurrent appends cannot claim the same slot (the loser hits a
		// unique violation) and the order is never ambiguous. Soft-deleted rows
		// are excluded so a replacement never fights a historical row.
		builder
			.HasIndex(asset => new { asset.PostId, asset.Position })
			.IsUnique()
			.HasDatabaseName("ux_post_media_assets_live_post_position")
			.HasFilter("is_deleted = false");

		// Attach/remove/read all resolve an asset by its tenant and post.
		builder
			.HasIndex(asset => new { asset.TenantId, asset.PostId })
			.HasDatabaseName("ix_post_media_assets_tenant_post");

		builder
			.HasOne(asset => asset.Post)
			.WithMany()
			.HasForeignKey(asset => asset.PostId)
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasOne(asset => asset.Tenant)
			.WithMany()
			.HasForeignKey(asset => asset.TenantId)
			.OnDelete(DeleteBehavior.Cascade);
	}
}
