using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Jobs.Entities;

public sealed class SystemJobDefinitionConfiguration : IEntityTypeConfiguration<SystemJobDefinition> {
	public void Configure(EntityTypeBuilder<SystemJobDefinition> builder) {
		builder.ToTable("system_job_definitions");
		builder.Property(entity => entity.JobKey).HasColumnName("job_key");
		builder.Property(entity => entity.CronExpression).HasColumnName("cron_expression");
		builder.Property(entity => entity.ScheduleEpoch).HasColumnName("schedule_epoch");
		builder.Property(entity => entity.IsEnabled).HasColumnName("is_enabled");
		builder.Property(entity => entity.Description).HasColumnName("description");
		builder.Property(entity => entity.LastEnqueuedAt).HasColumnName("last_enqueued_at");
		// Dashboard-configurable recurring system jobs (design §4.3). A BaseAttributes
		// entity — the uuidv7 id + soft-delete columns come from the generic loop below;
		// this block adds the explicit snake_case PK name and the job_key uniqueness
		// invariant scoped to non-deleted rows.
		builder.HasKey(entity => entity.Id).HasName("pk_system_job_definitions");
		builder.Property(entity => entity.IsEnabled).HasDefaultValue(true);
		builder.Property(entity => entity.ScheduleEpoch).HasDefaultValueSql("gen_random_uuid()");
		// §4.3 specifies a database-level DEFAULT false, so raw-SQL inserts (which
		// bypass _UpdateAuditFields) can never leave is_deleted NULL-ish/unset.
		builder.Property(entity => entity.IsDeleted).HasDefaultValue(false);
		builder.Property(entity => entity.CreatedAt).HasDefaultValueSql("now()");
		builder.Property(entity => entity.UpdatedAt).HasDefaultValueSql("now()");

		builder
			.HasIndex(entity => entity.JobKey)
			.IsUnique()
			.HasDatabaseName("ux_system_job_definitions_job_key")
			.HasFilter("is_deleted = false");
	}
}
