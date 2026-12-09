using Microsoft.EntityFrameworkCore;

namespace PublyApp.Api.Data;

/// <summary>
/// Database mapping of the shared <see cref="BaseAttributesNoKey"/> and <see cref="BaseAttributes"/>
/// bases (column names and the key), kept out of the entity classes (#2690). Applied once to every
/// entity that derives from them, before the per-entity configurations add their own mapping.
/// </summary>
public static class BaseAttributesMapping {
	public static void Apply(ModelBuilder modelBuilder) {
		foreach (var entityType in modelBuilder.Model.GetEntityTypes().Select(type => type.ClrType).ToList()) {
			if (!typeof(BaseAttributesNoKey).IsAssignableFrom(entityType)) {
				continue;
			}

			var entity = modelBuilder.Entity(entityType);
			entity.Property(nameof(BaseAttributesNoKey.CreatedAt)).HasColumnName("created_at");
			entity.Property(nameof(BaseAttributesNoKey.UpdatedAt)).HasColumnName("updated_at");
			entity.Property(nameof(BaseAttributesNoKey.IsDeleted)).HasColumnName("is_deleted");
			entity.Property(nameof(BaseAttributesNoKey.DeletedAt)).HasColumnName("deleted_at");

			if (typeof(BaseAttributes).IsAssignableFrom(entityType)) {
				entity.HasKey(nameof(BaseAttributes.Id));
				entity.Property(nameof(BaseAttributes.Id)).HasColumnName("id");
			}
		}
	}
}
