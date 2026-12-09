using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Invitations.Entities;

public sealed class InvitationEmailOutboxConfiguration : IEntityTypeConfiguration<InvitationEmailOutbox> {
	public void Configure(EntityTypeBuilder<InvitationEmailOutbox> builder) {
		builder.ToTable("invitation_email_outbox");

		builder.Property(outbox => outbox.Email).HasColumnName("email");
		builder.Property(outbox => outbox.Kind).HasColumnName("kind");
		builder.Property(outbox => outbox.TenantName).HasColumnName("tenant_name");
		builder.Property(outbox => outbox.Token).HasColumnName("token");
		builder.Property(outbox => outbox.InvitationId).HasColumnName("invitation_id");
		builder.Property(outbox => outbox.FoldedJobId).HasColumnName("folded_job_id");
		builder.Property(outbox => outbox.Status).HasColumnName("status");
		builder.Property(outbox => outbox.AttemptCount).HasColumnName("attempt_count");
		builder.Property(outbox => outbox.LastError).HasColumnName("last_error");
		builder.Property(outbox => outbox.NextAttemptAt).HasColumnName("next_attempt_at");
		builder.Property(outbox => outbox.SentAt).HasColumnName("sent_at");
		builder.Property(outbox => outbox.ClaimedAt).HasColumnName("claimed_at");

		builder.HasIndex(outbox => new { outbox.Status, outbox.NextAttemptAt });
		builder.HasIndex(outbox => outbox.InvitationId);
	}
}
