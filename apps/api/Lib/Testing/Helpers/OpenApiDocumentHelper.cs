
using System.Text.Json;

namespace PublyApp.Api.Lib.Testing.Helpers;

internal static class OpenApiDocumentHelper {
	// The committed document, read from the repository root and never from the build
	// copy under .artifacts/bin: a stale copy must not keep a contract spec green while
	// the drift gate reads different bytes.
	private const string _CommittedDocumentRelativePath = "apps/api/openapi.json";

	public static string CommittedDocumentPath {
		get {
			return Path.Combine(
				OpenApiDocumentHelper.FindRepoRoot(),
				OpenApiDocumentHelper._CommittedDocumentRelativePath
			);
		}
	}

	public static async Task<JsonDocument> ReadAsync() {
		await using var stream = File.OpenRead(OpenApiDocumentHelper.CommittedDocumentPath);
		return await JsonDocument.ParseAsync(stream);
	}

	public static async Task<string> ReadTextAsync() {
		return await File.ReadAllTextAsync(OpenApiDocumentHelper.CommittedDocumentPath);
	}

	public static async Task<byte[]> ReadCommittedBytesAsync() {
		return await File.ReadAllBytesAsync(OpenApiDocumentHelper.CommittedDocumentPath);
	}

	/// <summary>
	/// The repository root marker (<c>justfile</c>), found by the same upward walk the
	/// application uses, so the specs and the CLI cannot disagree on where the root is.
	/// </summary>
	public static string FindRepoRoot() {
		var justfile = AppEnvironment.FindFileUpwards("justfile");
		if (justfile is null) {
			throw new FileNotFoundException(
				"Could not locate the repository root (justfile) above "
					+ Directory.GetCurrentDirectory(),
				"justfile"
			);
		}

		var repoRoot = Path.GetDirectoryName(justfile);
		if (repoRoot is null) {
			throw new InvalidOperationException(
				$"Could not derive the repository root from '{justfile}'."
			);
		}

		return repoRoot;
	}
}
