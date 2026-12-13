namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>Locates the apps/api source root for specs that scan the source tree.</summary>
public static class ApiSourceRoot {
	// The test assembly runs from apps/api/.artifacts/bin/...; resolve the checkout root
	// with the shared root rule, then take its apps/api child.
	public static string Find() {
		return Path.Combine(
			AppEnvironment.FindRepoRoot(AppContext.BaseDirectory),
			"apps",
			"api"
		);
	}
}
