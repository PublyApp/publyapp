using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.AuditLogs.Entities;

public sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog> {
	public void Configure(EntityTypeBuilder<AuditLog> builder) {
		builder.ToTable("audit_logs");

		builder.Property(auditLog => auditLog.UserId).HasColumnName("user_id");
		builder.Property(auditLog => auditLog.Action).HasColumnName("action");
		builder.Property(auditLog => auditLog.TargetId).HasColumnName("target_id");
		builder.Property(auditLog => auditLog.Details).HasColumnName("details");
		builder.Property(auditLog => auditLog.IpAddress).HasColumnName("ip_address");
		builder.Property(auditLog => auditLog.UserAgent).HasColumnName("user_agent");

		builder.HasIndex(auditLog => new { auditLog.UserId, auditLog.CreatedAt });
		builder.HasIndex(auditLog => new { auditLog.Action, auditLog.CreatedAt });
		builder.HasIndex(auditLog => auditLog.TargetId);
	}
}
