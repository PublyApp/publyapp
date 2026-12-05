using System.Globalization;
using System.Text;

using Microsoft.AspNetCore.OpenApi;
using Microsoft.Extensions.Options;
using Microsoft.OpenApi;

using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Extensions;

namespace PublyApp.Api.Lib;

/// <summary>
/// Writes the OpenAPI document from the API host's endpoint graph without starting the
/// host: no server, no hosted service, no database, no data-protection key ring and no
/// runtime configuration. The command is the only writer of <c>apps/api/openapi.json</c>.
/// </summary>
public static class OpenApiDocumentCli {
	public const string CommandName = "openapi:generate";
	// Explicit opt-in for a mode that exits 0 without serving or booting. Mirrors the
	// #1319 probe gate: an accidental argument in a deployed container must refuse
	// loudly instead of producing a clean-looking no-host exit. Only the
	// `pnpm openapi:generate` script sets it.
	public const string GenerateFlagName = "PUBLYAPP_OPENAPI_GENERATE";

	private const string _DocumentName = "v1";
	private const string _DefaultOutputPath = "apps/api/openapi.json";

	/// <summary>
	/// Runs the command when it is the first argument. Returns false for every other
	/// invocation so <see cref="Program.Main"/> keeps its normal boot path.
	/// </summary>
	public static async Task<bool> TryRunAsync(
		string[] args,
		CancellationToken cancellationToken = default
	) {
		if (
			args.Length == 0
			|| !string.Equals(args[0], OpenApiDocumentCli.CommandName, StringComparison.Ordinal)
		) {
			return false;
		}

		OpenApiDocumentCli._EnforceExplicitOptIn();

		var outputPath =
			args.Length > 1
				? args[1]
				: OpenApiDocumentCli._ResolveDefaultOutputPath();
		await OpenApiDocumentCli.GenerateAsync(outputPath, cancellationToken);
		Console.WriteLine($"OpenAPI document written to {outputPath}");
		return true;
	}

	// Hard gate (#2561 review): the argument alone must never be enough. A deployed
	// container that accidentally carries `openapi:generate` would otherwise write a file
	// and exit 0 — a clean-looking no-host outage. Refuse with a plain-words cause before
	// composing anything, unless the dedicated flag is set by the package script.
	private static void _EnforceExplicitOptIn() {
		var rawValue = Environment.GetEnvironmentVariable(OpenApiDocumentCli.GenerateFlagName);
		if (ExplicitOptIn.IsAccepted(rawValue)) {
			return;
		}

		Console.Error.WriteLine(
			$"{OpenApiDocumentCli.CommandName} was refused: "
				+ $"{OpenApiDocumentCli.GenerateFlagName} is not set to 1 (or true). "
				+ "OpenAPI generation is an explicit command, never a boot path; run "
				+ "`pnpm openapi:generate` from the repository root."
		);
		Environment.Exit(ExplicitOptIn.RejectedExitCode);
	}

	/// <summary>
	/// Composes only what the OpenAPI generator reads — the endpoint graph and the shared
	/// document options — then serialises the document to <paramref name="outputPath"/>.
	/// </summary>
	public static async Task GenerateAsync(
		string outputPath,
		CancellationToken cancellationToken = default
	) {
		var builder = WebApplication.CreateBuilder(new WebApplicationOptions {
			Args = [],
			ApplicationName = typeof(Program).Assembly.GetName().Name ?? "PublyApp.Api",
		});
		builder.Logging.ClearProviders();
		builder.Services.AddAppOpenApi();
		// Endpoint parameter inference asks the DI container which parameter types are
		// services, so only the registrations that affect binding are needed — not the web
		// surface (CORS, rate limiting, authentication, problem details). None of them
		// reads runtime configuration at registration time (factories and options are
		// lazy), which is what keeps this path database- and key-ring-free.
		builder.AddInfraServices();
		builder.AddAppServices(readDiManifestSetting: false);
		builder.AddJobProducerServices();

		await using var app = builder.Build();
		Program.MapDocumentedEndpoints(app);
		// The ApiExplorer reads the DI EndpointDataSource, which the host normally fills
		// from the app's data sources at startup. Wiring routing here makes the mapped
		// endpoints visible without starting the server.
		app.UseRouting();
		app.UseEndpoints(_ => { });

		var provider = app.Services.GetRequiredKeyedService<IOpenApiDocumentProvider>(
			OpenApiDocumentCli._DocumentName
		);
		var document = await provider.GetOpenApiDocumentAsync(cancellationToken);
		// Same named options the runtime endpoint serialises with: reading the version
		// from AddAppOpenApi's registration (never a literal here) keeps the committed
		// document and /openapi/v1.json on one specification version.
		var openApiVersion = app.Services
			.GetRequiredService<IOptionsMonitor<OpenApiOptions>>()
			.Get(OpenApiDocumentCli._DocumentName)
			.OpenApiVersion;
		await OpenApiDocumentCli._WriteAsync(
			document,
			outputPath,
			openApiVersion,
			cancellationToken
		);
	}

	/// <summary>
	/// Resolves <c>apps/api/openapi.json</c> from the repository root when the caller passes
	/// no path (manual runs). The build target and <c>pnpm openapi:generate</c> pass it
	/// explicitly.
	/// </summary>
	private static string _ResolveDefaultOutputPath() {
		// Same upward walk as the .env loader (#2561 review): one root rule, not two.
		var justfile = AppEnvironment.FindFileUpwards("justfile");
		if (justfile is null) {
			throw new InvalidOperationException(
				"Could not locate the repository root (justfile) above "
					+ Directory.GetCurrentDirectory()
			);
		}

		var repoRoot = Path.GetDirectoryName(justfile);
		if (repoRoot is null) {
			throw new InvalidOperationException(
				$"Could not derive the repository root from '{justfile}'."
			);
		}

		return Path.Combine(repoRoot, OpenApiDocumentCli._DefaultOutputPath);
	}

	private static async Task _WriteAsync(
		OpenApiDocument document,
		string outputPath,
		OpenApiSpecVersion openApiVersion,
		CancellationToken cancellationToken
	) {
		// Same writer and specification version as the runtime /openapi/v1.json endpoint,
		// written as UTF-8 without a BOM and without a trailing newline.
		using var textWriter = new StringWriter(CultureInfo.InvariantCulture);
		await document.SerializeAsync(
			new OpenApiJsonWriter(textWriter),
			openApiVersion,
			cancellationToken
		);

		var fullPath = Path.GetFullPath(outputPath);
		var directory = Path.GetDirectoryName(fullPath);
		if (directory is not null) {
			Directory.CreateDirectory(directory);
		}
		await File.WriteAllTextAsync(
			fullPath,
			textWriter.ToString(),
			new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
			cancellationToken
		);
	}
}
