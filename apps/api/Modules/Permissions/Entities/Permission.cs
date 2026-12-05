using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Roles.Entities;

namespace PublyApp.Api.Modules.Permissions.Entities;

[Table("permissions")]
public record Permission : INoTenantEntity {
	[Key]
	[Column("key")]
	public string Key { get; init; } = string.Empty;

	[Column("scope")]
	public PermissionScope Scope { get; init; }

	// Runtime-only property - not mapped to database
	[NotMapped]
	[JsonIgnore]
	public Dictionary<string, PermissionTranslation> Translations { get; init; } = new();

	// Audit properties (from BaseAttributesNoKey)
	// Using 'set' for EF Core audit tracking, while main properties remain immutable
	[Column("created_at")]
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	[Column("updated_at")]
	public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

	[Column("is_deleted")]
	public bool IsDeleted { get; set; } = false;

	[Column("deleted_at")]
	public DateTime? DeletedAt { get; set; }

	private Permission() {
		// Parameterless constructor for EF Core materialization
	}

	private Permission(string key, PermissionScope scope) {
		if (string.IsNullOrEmpty(key)) {
			throw new ArgumentException("Key cannot be empty", nameof(key));
		}

		if (!Enum.IsDefined(scope)) {
			throw new ArgumentOutOfRangeException(nameof(scope), "Invalid scope");
		}

		if (scope == PermissionScope.Tenant
			&& !key.StartsWith(ScopeKeyPrefix.Tenant, StringComparison.Ordinal)) {
			throw new ArgumentException(
				"Tenant permission key must start with " + ScopeKeyPrefix.Tenant,
				nameof(key)
			);
		} else if (scope == PermissionScope.Staff
			&& !key.StartsWith(ScopeKeyPrefix.Staff, StringComparison.Ordinal)) {
			throw new ArgumentException(
				"Staff permission key must start with " + ScopeKeyPrefix.Staff,
				nameof(key)
			);
		} else if (scope == PermissionScope.Project
			&& !key.StartsWith(ScopeKeyPrefix.Project, StringComparison.Ordinal)) {
			throw new ArgumentException(
				"Project permission key must start with " + ScopeKeyPrefix.Project,
				nameof(key)
			);
		}

		this.Key = key;
		this.Scope = scope;
	}

	// Navigation properties
	[JsonIgnore]
	public ICollection<RolePermission> RolePermissions { get; set; } = [];

	public static Permission CreateTenantPermission(
		string key,
		Dictionary<string, PermissionTranslation>? translations = null
	) {
		return new Permission(
			string.Join(Permission.KeySeparator, new string[] { ScopeKeyPrefix.Tenant, key.ToLowerInvariant() }),
			PermissionScope.Tenant
		) {
			Translations = translations ?? new()
		};
	}

	public static Permission CreateStaffPermission(
		string key,
		Dictionary<string, PermissionTranslation>? translations = null
	) {
		return new Permission(
			string.Join(Permission.KeySeparator, new string[] { ScopeKeyPrefix.Staff, key.ToLowerInvariant() }),
			PermissionScope.Staff
		) {
			Translations = translations ?? new()
		};
	}

	public static Permission CreateProjectPermission(
		string key,
		Dictionary<string, PermissionTranslation>? translations = null
	) {
		return new Permission(
			string.Join(Permission.KeySeparator, new string[] { ScopeKeyPrefix.Project, key.ToLowerInvariant() }),
			PermissionScope.Project
		) {
			Translations = translations ?? new()
		};
	}

	/// <summary>
	/// Declares a tenant permission and its English and French copy in one place.
	/// Each tuple is ordered (name, description); the key is composed as
	/// <c>tenant.{prefix}.{key}</c>, exactly like <see cref="CreateTenantPermission"/>.
	/// </summary>
	public static Permission DeclareTenant(
		string prefix,
		string key,
		(string Name, string Description) en,
		(string Name, string Description) fr
	) {
		return Permission._Declare(PermissionScope.Tenant, prefix, key, en, fr);
	}

	/// <summary>
	/// Declares a staff permission and its English and French copy in one place.
	/// Each tuple is ordered (name, description); the key is composed as
	/// <c>staff.{prefix}.{key}</c>, exactly like <see cref="CreateStaffPermission"/>.
	/// </summary>
	public static Permission DeclareStaff(
		string prefix,
		string key,
		(string Name, string Description) en,
		(string Name, string Description) fr
	) {
		return Permission._Declare(PermissionScope.Staff, prefix, key, en, fr);
	}

	/// <summary>
	/// The single declaration flow shared by every scope: prefix/key guards, key composition
	/// and the two-locale translation chain. The scope only picks the stored key prefix.
	/// </summary>
	private static Permission _Declare(
		PermissionScope scope,
		string prefix,
		string key,
		(string Name, string Description) en,
		(string Name, string Description) fr
	) {
		if (string.IsNullOrWhiteSpace(prefix)) {
			throw new ArgumentException("Prefix cannot be empty", nameof(prefix));
		}

		if (string.IsNullOrWhiteSpace(key)) {
			throw new ArgumentException("Key cannot be empty", nameof(key));
		}

		var composedKey = string.Join(Permission.KeySeparator, new string[] { prefix, key });
		var translations = Permission._BuildTranslations(en, fr);
		return scope switch {
			PermissionScope.Tenant => Permission.CreateTenantPermission(composedKey, translations),
			PermissionScope.Staff => Permission.CreateStaffPermission(composedKey, translations),
			PermissionScope.Project => Permission.CreateProjectPermission(composedKey, translations),
			_ => throw new ArgumentOutOfRangeException(nameof(scope), "Unsupported permission scope")
		};
	}

	private static Dictionary<string, PermissionTranslation> _BuildTranslations(
		(string Name, string Description) en,
		(string Name, string Description) fr
	) {
		return new Dictionary<string, PermissionTranslation> {
			[SupportedLanguage.English] = new PermissionTranslation {
				Name = en.Name,
				Description = en.Description
			},
			[SupportedLanguage.French] = new PermissionTranslation {
				Name = fr.Name,
				Description = fr.Description
			}
		};
	}

	public static class ScopeKeyPrefix {
		public static readonly string Staff = "staff";
		public static readonly string Tenant = "tenant";
		public static readonly string Project = "project";
	}

	public static readonly string KeySeparator = ".";

	/// <summary>
	/// Gets the translation for a specific locale, or null if not found.
	/// </summary>
	public PermissionTranslation? GetTranslation(string locale) {
		return this.Translations.TryGetValue(locale, out var translation) ? translation : null;
	}

	/// <summary>
	/// Sets the translation for a specific locale.
	/// Returns a new record instance with the updated translation.
	/// </summary>
	public Permission SetTranslation(string locale, PermissionTranslation translation) {
		var updatedTranslations = new Dictionary<string, PermissionTranslation>(this.Translations) {
			[locale] = translation
		};
		return this with {
			Translations = updatedTranslations
		};
	}

	/// <summary>
	/// Gets all translations as a dictionary.
	/// </summary>
	public Dictionary<string, PermissionTranslation> GetAllTranslations() {
		return this.Translations;
	}

	/// <summary>
	/// Sets all translations at once.
	/// Returns a new record instance with the updated translations.
	/// </summary>
	public Permission SetAllTranslations(Dictionary<string, PermissionTranslation> translations) {
		return this with {
			Translations = translations
		};
	}
}

/// <summary>
/// Represents translated name and description for a permission.
/// </summary>
public record PermissionTranslation {
	[JsonPropertyName("name")]
	public required string Name { get; init; }

	[JsonPropertyName("description")]
	public string? Description { get; init; }
}

public enum PermissionScope {
	Staff = 0,
	Tenant = 1,
	Project = 2
}
