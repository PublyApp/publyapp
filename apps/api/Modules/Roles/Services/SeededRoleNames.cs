using System.Text.Json;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The names the UI shows for the seeded roles, read from the same i18n files the front renders
/// them from (one source, no second list). The API has no request language, so a search term
/// matches the name in every locale: "Propriétaire" and "Owner" both find the Owner role.
/// </summary>
internal static class SeededRoleNames {
	public const string OwnerKey = "owner-chip-label";
	public const string DefaultKey = "default-role-name";

	private static readonly string[] _Resources = ["PublyApp.CommonI18n.en.json", "PublyApp.CommonI18n.fr.json"];

	private static readonly Lazy<Dictionary<string, string[]>> _Names = new(SeededRoleNames._Load);

	/// <summary>True when <paramref name="term"/> is part of the name behind <paramref name="key"/> in any locale.</summary>
	public static bool AnyContains(string key, string term) {
		return SeededRoleNames._Names.Value[key].Any(name => name.Contains(term, StringComparison.OrdinalIgnoreCase));
	}

	private static Dictionary<string, string[]> _Load() {
		var files = SeededRoleNames._Resources.Select(SeededRoleNames._Parse).ToList();
		try {
			return new[] { SeededRoleNames.OwnerKey, SeededRoleNames.DefaultKey }.ToDictionary(
				key => key,
				key => files.Select(file => file.RootElement.GetProperty(key).GetString() ?? string.Empty).ToArray()
			);
		} finally {
			files.ForEach(file => file.Dispose());
		}
	}

	private static JsonDocument _Parse(string resource) {
		using var stream = typeof(SeededRoleNames).Assembly.GetManifestResourceStream(resource);
		if (stream is null) {
			throw new InvalidOperationException($"Embedded i18n file '{resource}' was not found");
		}

		return JsonDocument.Parse(stream);
	}
}
