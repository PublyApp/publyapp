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

	/// <summary>
	/// Every non-spec source file under <c>Modules/*/Entities/</c> (subfolders included): the one
	/// definition of "an entity file" shared by the entity architecture guards.
	/// </summary>
	public static IEnumerable<string> ModuleEntityFiles(string apiRoot) {
		var modulesRoot = Path.Combine(apiRoot, "Modules");

		return Directory.EnumerateFiles(modulesRoot, "*.cs", SearchOption.AllDirectories)
			.Where(file => Path.GetRelativePath(modulesRoot, file).Replace('\\', '/').Split('/') is [_, "Entities", ..])
			.Where(file => !file.EndsWith(".Spec.cs", StringComparison.Ordinal));
	}
}
