using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Entities;

/// <summary>
/// Renders a permission catalog one line per permission, sorted by key, for the tenant and
/// staff snapshot proofs. The line format is pinned data: a changed byte is a data migration,
/// never a refactor.
/// </summary>
internal static class PermissionCatalogSnapshot {
	public static string Render(
		IEnumerable<(ISlicePermissions Slice, Permission Permission)> catalog
	) {
		var entries = new List<(string Key, string Line)>();
		foreach (var (slice, permission) in catalog) {
			var english = permission.GetTranslation(SupportedLanguage.English);
			var french = permission.GetTranslation(SupportedLanguage.French);
			Assert.NotNull(english);
			Assert.NotNull(french);

			entries.Add((
				permission.Key,
				$"{slice.GetType().Name}|{slice.KeyPrefix}|{permission.Key}|"
				+ $"{english.Name}|{english.Description}|{french.Name}|{french.Description}"
			));
		}

		return string.Join(
			'\n',
			entries
				.OrderBy(entry => entry.Key, StringComparer.Ordinal)
				.Select(entry => entry.Line)
		);
	}
}
