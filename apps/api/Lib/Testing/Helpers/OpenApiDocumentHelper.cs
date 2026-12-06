
using System.Text.Json;

namespace PublyApp.Api.Lib.Testing.Helpers;

internal static class OpenApiDocumentHelper {
	// The committed document, read from the repository root and never from the build
	// copy under .artifacts/bin: a stale copy must not keep a contract spec green while
	// the drift gate reads different bytes. Anchored at the test output directory so a
	// `dotnet test` launched from outside the checkout still finds the root.
	public static string CommittedDocumentPath {
		get {
			return Path.Combine(
				AppEnvironment.FindRepoRoot(AppContext.BaseDirectory),
				OpenApiDocumentCli.CommittedDocumentRelativePath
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
}
