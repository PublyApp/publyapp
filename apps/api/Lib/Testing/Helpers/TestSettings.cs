using PublyApp.Api.Lib.Settings;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// Shared typed-settings values for specs that construct a service directly.
/// One place per settings record (#2743): a spec needing a different value
/// builds its own record, e.g. <c>new PaginationSettings(DefaultLimit: 2)</c>.
/// </summary>
public static class TestSettings {
	public static PaginationSettings Pagination { get; } =
		new(DefaultLimit: 100);
}
