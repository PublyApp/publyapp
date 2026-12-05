namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// In-image readiness probe for the API and All roles, the HTTP counterpart of
/// <see cref="Jobs.WorkerHealthCli"/>. Chiseled runtime images ship no shell, curl or wget,
/// so the container healthcheck runs this same assembly:
/// <c>dotnet PublyApp.Api.dll --http-health [url]</c> exits 0 iff the local readiness
/// endpoint answers 2xx, 1 otherwise. No host is built, no socket is bound, no database is
/// touched. The URL defaults to the readiness endpoint the deploy manifests gate routing on.
/// </summary>
public static class HttpHealthCli {
	public const string HealthArg = "--http-health";

	// Exit codes follow the Docker healthcheck convention: 0 healthy, 1 unhealthy.
	public const int HealthyExitCode = 0;
	public const int UnhealthyExitCode = 1;

	public const string DefaultUrl = "http://127.0.0.1:5000/health/ready";

	/// <summary>
	/// Returns true iff the args request the health probe (command handled). On handling,
	/// sets <see cref="Environment.ExitCode"/> so the process exits with the probe result.
	/// </summary>
	public static bool TryRun(string[] args) {
		if (!HttpHealthCli._IsRequested(args)) {
			// The normal boot path must not even allocate a probe.
			return false;
		}

		// The process ends right after the probe, so the adapter's lifetime is the process.
		using var probe = new HttpClientHealthEndpointProbeAdapter();
		return HttpHealthCli._Run(args, probe);
	}

	/// <summary>Same contract, with the port supplied by the spec.</summary>
	public static bool TryRun(string[] args, IHealthEndpointProbe probe) {
		if (!HttpHealthCli._IsRequested(args)) {
			return false;
		}

		return HttpHealthCli._Run(args, probe);
	}

	private static bool _IsRequested(string[] args) {
		return args.Length > 0
			&& args[0].Equals(HttpHealthCli.HealthArg, StringComparison.Ordinal);
	}

	private static bool _Run(string[] args, IHealthEndpointProbe probe) {
		var url = args.Length > 1 ? args[1] : HttpHealthCli.DefaultUrl;
		Environment.ExitCode = probe
			.IsHealthyAsync(url, CancellationToken.None)
			.GetAwaiter()
			.GetResult()
			? HttpHealthCli.HealthyExitCode
			: HttpHealthCli.UnhealthyExitCode;
		return true;
	}
}
