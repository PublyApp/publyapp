using System.Text.Json.Serialization;

namespace PublyApp.Api.Modules.Permissions.Entities;

/// <summary>
/// Represents translated name and description for a permission.
/// </summary>
public record PermissionTranslation {
	[JsonPropertyName("name")]
	public required string Name { get; init; }

	[JsonPropertyName("description")]
	public string? Description { get; init; }
}
