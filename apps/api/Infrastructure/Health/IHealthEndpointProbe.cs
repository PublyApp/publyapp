namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// One need, isolated behind a port: ask a local HTTP health endpoint whether this process
/// is ready. The container healthcheck has no shell, curl or wget in a chiseled image, so
/// <see cref="HttpHealthCli"/> runs this probe inside the image instead. The port keeps the
/// exit-code decision testable with a memory adapter (no socket, no timing).
/// </summary>
public interface IHealthEndpointProbe {
	Task<bool> IsHealthyAsync(string url, CancellationToken cancellationToken);
}
