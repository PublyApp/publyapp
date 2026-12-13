using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace PublyApp.Api.Modules.Uploads.Entities;

/// <summary>
/// Mapping for <see cref="UploadBudget"/>. Exactly one global row is guaranteed by
/// the partial unique index on scope_kind where scope_key IS NULL; per-scope rows
/// are unique per (scope_kind, scope_key). Rows are seeded/configured at startup
/// from AppEnvironment (UPLOAD_GLOBAL_MAX_BYTES / UPLOAD_PER_STAFF_MAX_BYTES) by
/// the admission service, not by a migration — budgets are config, not schema.
/// </summary>
public sealed class UploadBudgetConfiguration : IEntityTypeConfiguration<UploadBudget> {
	public void Configure(EntityTypeBuilder<UploadBudget> builder) {
		builder.ToTable("upload_budgets");
		builder.HasKey(entity => entity.Id);
		builder.Property(entity => entity.Id).HasColumnName("id");
		builder.Property(entity => entity.ScopeKind).HasColumnName("scope_kind");
		builder.Property(entity => entity.ScopeKey).HasColumnName("scope_key");
		builder.Property(entity => entity.MaxBytes).HasColumnName("max_bytes");
		builder.Property(entity => entity.ReservedBytes).HasColumnName("reserved_bytes");
		builder.Property(entity => entity.CommittedBytes).HasColumnName("committed_bytes");

		builder.ToTable(table => {
			table.HasCheckConstraint(
				"CK_UploadBudgets_ScopeKind",
				"scope_kind IN (10, 20)"
			);
			table.HasCheckConstraint(
				"CK_UploadBudgets_MaxBytes",
				"max_bytes > 0"
			);
			table.HasCheckConstraint(
				"CK_UploadBudgets_Accounting",
				"reserved_bytes >= 0 AND committed_bytes >= 0"
			);
		});

		builder
			.HasIndex(budget => new { budget.ScopeKind, budget.ScopeKey })
			.IsUnique()
			.AreNullsDistinct(false)
			.HasDatabaseName("ux_upload_budgets_scope");
	}
}
