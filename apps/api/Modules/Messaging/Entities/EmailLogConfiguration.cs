using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Messaging.Entities;

public sealed class EmailLogConfiguration : IEntityTypeConfiguration<EmailLog> {
	public void Configure(EntityTypeBuilder<EmailLog> builder) {
		builder.ToTable("email_log");
		builder.Property(entity => entity.Id).HasColumnName("id");
		builder.Property(entity => entity.JobId).HasColumnName("job_id");
		builder.Property(entity => entity.LegacyOutboxId).HasColumnName("legacy_outbox_id");
		builder.Property(entity => entity.Kind).HasColumnName("kind");
		builder.Property(entity => entity.Recipient).HasColumnName("recipient");
		builder.Property(entity => entity.Outcome).HasColumnName("outcome");
		builder.Property(entity => entity.InvitationId).HasColumnName("invitation_id");
		builder.Property(entity => entity.UserId).HasColumnName("user_id");
		builder.Property(entity => entity.ProviderMessageId).HasColumnName("provider_message_id");
		builder.Property(entity => entity.RequestSha256).HasColumnName("request_sha256");
		builder.Property(entity => entity.Attempts).HasColumnName("attempts");
		builder.Property(entity => entity.LastError).HasColumnName("last_error");
		builder.Property(entity => entity.EvidenceSource).HasColumnName("evidence_source");
		builder.Property(entity => entity.ProviderEventId).HasColumnName("provider_event_id");
		builder.Property(entity => entity.OccurredAt).HasColumnName("occurred_at");
		builder.Property(entity => entity.CreatedAt).HasColumnName("created_at");
		builder.Property(entity => entity.UpdatedAt).HasColumnName("updated_at");

		// Append-only email delivery record (design §4.4, F20). Not a BaseAttributes
		// entity — written once at a terminal outcome and never mutated/soft-deleted; the
		// uuidv7 id + now() timestamps are configured explicitly here. Indexes serve the
		// support query (recipient+time), kind/time, related-entity lookups, and the
		// unique job_id idempotency marker (§5.4). No FK constraints on invitation_id /
		// user_id — an audit trail must outlive the rows it references.
		builder.HasKey(entity => entity.Id).HasName("pk_email_log");
		builder.Property(entity => entity.Id).HasDefaultValueSql("uuidv7()");
		builder.Property(entity => entity.Attempts).HasDefaultValue(0);
		builder.Property(entity => entity.EvidenceSource).HasDefaultValueSql("'local'");
		builder.Property(entity => entity.OccurredAt).HasDefaultValueSql("now()");
		builder.Property(entity => entity.CreatedAt).HasDefaultValueSql("now()");
		builder.Property(entity => entity.UpdatedAt).HasDefaultValueSql("now()");

		builder
			.HasIndex(entity => new { entity.Kind, entity.OccurredAt })
			.HasDatabaseName("ix_email_log_kind_occurred_at");
		builder
			.HasIndex(entity => new { entity.Recipient, entity.OccurredAt })
			.HasDatabaseName("ix_email_log_recipient_occurred_at");
		builder
			.HasIndex(entity => entity.InvitationId)
			.HasDatabaseName("ix_email_log_invitation_id")
			.HasFilter("invitation_id IS NOT NULL");
		builder
			.HasIndex(entity => entity.UserId)
			.HasDatabaseName("ix_email_log_user_id")
			.HasFilter("user_id IS NOT NULL");

		builder
			.HasIndex(entity => entity.OccurredAt)
			.HasDatabaseName("ix_email_log_occurred_at");
		builder
			.HasIndex(entity => new { entity.OccurredAt, entity.Id })
			.HasDatabaseName("ix_email_log_occurred_at_id");
		builder
			.HasIndex(entity => entity.OccurredAt)
			.HasDatabaseName("ix_email_log_permanently_failed_occurred_at")
			.HasFilter("outcome = 2");

		// Provider correlation lookup (F3/F20): resolve a delivery by provider message
		// id. Partial — only accepted sends carry one.
		builder
			.HasIndex(entity => entity.ProviderMessageId)
			.HasDatabaseName("ix_email_log_provider_message_id")
			.HasFilter("provider_message_id IS NOT NULL");

		// One terminal outcome per job: doubles as the handler idempotency marker
		// (§5.4 — a reclaimed job whose row exists must not resend).
		builder
			.HasIndex(entity => entity.JobId)
			.IsUnique()
			.HasDatabaseName("ux_email_log_job_id")
			.HasFilter("job_id IS NOT NULL");

		// One historical row per source outbox row: the arbiter that makes the fold's
		// back-copy idempotent and re-run-safe across R1/R2 (§4.4/§4.6, F4/C3).
		builder
			.HasIndex(entity => entity.LegacyOutboxId)
			.IsUnique()
			.HasDatabaseName("ux_email_log_legacy_outbox_id")
			.HasFilter("legacy_outbox_id IS NOT NULL");

		// Provider evidence dedup (§4.4): rejects a concurrent webhook/reconciliation
		// replay of the same event.
		builder
			.HasIndex(entity => entity.ProviderEventId)
			.IsUnique()
			.HasDatabaseName("ux_email_log_provider_event_id")
			.HasFilter("provider_event_id IS NOT NULL");

		// The email-log-retention age sweep (§7.3). Both composite indexes above lead
		// with kind/recipient, so neither can serve a global scan by age (R5-3).
		//
		// Retain the legacy global time index for targeted analytics queries that still
		// probe only by occurred_at.
	}
}
