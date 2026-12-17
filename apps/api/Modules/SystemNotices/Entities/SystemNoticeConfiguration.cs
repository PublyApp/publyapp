using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.SystemNotices.Entities;

public sealed class SystemNoticeConfiguration : IEntityTypeConfiguration<SystemNotice> {
	public void Configure(EntityTypeBuilder<SystemNotice> builder) {
		builder.ToTable("system_notices");
		builder.HasIndex(entity => new { entity.StartsAt, entity.ExpiresAt });
		builder.HasIndex(entity => entity.Severity);
		builder.Property(entity => entity.Severity).HasColumnName("severity");
		builder.Property(entity => entity.Title).HasColumnName("title");
		builder.Property(entity => entity.Message).HasColumnName("message");
		builder.Property(entity => entity.StartsAt).HasColumnName("starts_at");
		builder.Property(entity => entity.ExpiresAt).HasColumnName("expires_at");
		builder.Property(entity => entity.CreatedByStaffId).HasColumnName("created_by_staff_id");
	}
}
