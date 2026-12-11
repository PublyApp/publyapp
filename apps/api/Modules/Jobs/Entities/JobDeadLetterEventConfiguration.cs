using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Jobs.Entities;

public sealed class JobDeadLetterEventConfiguration : IEntityTypeConfiguration<JobDeadLetterEvent> {
	public void Configure(EntityTypeBuilder<JobDeadLetterEvent> builder) {
		builder.ToTable("job_dead_letter_events");
		builder.Property(entity => entity.Id).HasColumnName("id");
		builder.Property(entity => entity.DeadLetterId).HasColumnName("dead_letter_id");
		builder.Property(entity => entity.Event).HasColumnName("event");
		builder.Property(entity => entity.DetectedBy).HasColumnName("detected_by");
		builder.Property(entity => entity.PriorStatus).HasColumnName("prior_status");
		builder.Property(entity => entity.NewStatus).HasColumnName("new_status");
		builder.Property(entity => entity.Details).HasColumnName("details").HasColumnType("jsonb");
		builder.Property(entity => entity.OccurredAt).HasColumnName("occurred_at");
		// Explicit snake_case PK constraint name, matching the Jobs module convention.
		builder.HasKey(entity => entity.Id).HasName("pk_job_dead_letter_events");
		builder.Property(entity => entity.Id).HasDefaultValueSql("uuidv7()");
		builder.Property(entity => entity.OccurredAt).HasDefaultValueSql("now()");

		builder
			.HasOne<JobDeadLetter>()
			.WithMany()
			.HasForeignKey(entity => entity.DeadLetterId)
			.HasConstraintName("fk_job_dead_letter_events_dead_letter_id")
			.OnDelete(DeleteBehavior.Cascade);

		builder
			.HasIndex(entity => new { entity.DeadLetterId, entity.OccurredAt })
			.HasDatabaseName("ix_job_dead_letter_events_dead_letter_id");
	}
}
