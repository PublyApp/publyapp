using System.Net;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Infrastructure.Health;

/// <summary>
/// The container healthcheck runs the assembly with <c>--http-health</c> because a
/// chiseled image has no shell, curl or wget. These specs pin the exit-code contract and
/// the adapter's mapping, not the HTTP stack itself.
/// </summary>
public sealed class HttpHealthCliSpec {
	[Fact]
	public void ItShouldExitHealthyWhenTheProbeReportsReady() {
		HttpHealthCliSpec._RunHttpHealthCli(new MemoryHealthEndpointProbeAdapter(true))
			.Should()
			.Be(HttpHealthCli.HealthyExitCode);
	}

	[Fact]
	public void ItShouldExitUnhealthyWhenTheProbeReportsNotReady() {
		HttpHealthCliSpec._RunHttpHealthCli(new MemoryHealthEndpointProbeAdapter(false))
			.Should()
			.Be(HttpHealthCli.UnhealthyExitCode);
	}

	[Fact]
	public void ItShouldProbeTheDefaultReadinessEndpoint() {
		var probe = new MemoryHealthEndpointProbeAdapter(true);

		HttpHealthCli.TryRun([HttpHealthCli.HealthArg], probe).Should().BeTrue();

		probe.LastUrl.Should().Be(HttpHealthCli.DefaultUrl);
	}

	[Fact]
	public void ItShouldProbeTheUrlGivenAsTheSecondArgument() {
		var probe = new MemoryHealthEndpointProbeAdapter(true);

		HttpHealthCli.TryRun([HttpHealthCli.HealthArg, "http://127.0.0.1:5000/health/live"], probe)
			.Should()
			.BeTrue();

		probe.LastUrl.Should().Be("http://127.0.0.1:5000/health/live");
	}

	[Fact]
	public void ItShouldNotHandleArgsOtherThanHttpHealth() {
		// Guards the CLI dispatch seam: anything else must fall through to the host.
		HttpHealthCli.TryRun(["seed-bulk"], new MemoryHealthEndpointProbeAdapter(true)).Should().BeFalse();
		HttpHealthCli.TryRun([], new MemoryHealthEndpointProbeAdapter(true)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldReportHealthyForASuccessfulResponse() {
		using var adapter = new HttpClientHealthEndpointProbeAdapter(
			new StubHttpMessageHandler(HttpStatusCode.OK)
		);

		(await adapter.IsHealthyAsync(HttpHealthCli.DefaultUrl, CancellationToken.None))
			.Should()
			.BeTrue();
	}

	[Fact]
	public async Task ItShouldReportUnhealthyForANonSuccessResponse() {
		using var adapter = new HttpClientHealthEndpointProbeAdapter(
			new StubHttpMessageHandler(HttpStatusCode.ServiceUnavailable)
		);

		(await adapter.IsHealthyAsync(HttpHealthCli.DefaultUrl, CancellationToken.None))
			.Should()
			.BeFalse();
	}

	[Fact]
	public async Task ItShouldReportUnhealthyWhenTheRequestFails() {
		using var adapter = new HttpClientHealthEndpointProbeAdapter(new StubHttpMessageHandler(fails: true));

		(await adapter.IsHealthyAsync(HttpHealthCli.DefaultUrl, CancellationToken.None))
			.Should()
			.BeFalse();
	}

	// Runs the probe exactly as Program.Main dispatches it and returns the exit code it
	// set, restoring Environment.ExitCode so a probe result never leaks into the test
	// runner's own exit status.
	private static int _RunHttpHealthCli(IHealthEndpointProbe probe) {
		var originalExitCode = Environment.ExitCode;
		try {
			HttpHealthCli.TryRun([HttpHealthCli.HealthArg], probe)
				.Should()
				.BeTrue("--http-health must be handled by the CLI");
			return Environment.ExitCode;
		} finally {
			Environment.ExitCode = originalExitCode;
		}
	}

	private sealed class MemoryHealthEndpointProbeAdapter(bool healthy) : IHealthEndpointProbe {
		public string? LastUrl { get; private set; }

		public Task<bool> IsHealthyAsync(string url, CancellationToken cancellationToken) {
			this.LastUrl = url;
			return Task.FromResult(healthy);
		}
	}

	private sealed class StubHttpMessageHandler : HttpMessageHandler {
		private readonly HttpStatusCode _StatusCode;
		private readonly bool _Fails;

		public StubHttpMessageHandler(HttpStatusCode statusCode) {
			this._StatusCode = statusCode;
		}

		public StubHttpMessageHandler(bool fails) {
			this._Fails = fails;
			this._StatusCode = HttpStatusCode.OK;
		}

		protected override Task<HttpResponseMessage> SendAsync(
			HttpRequestMessage request,
			CancellationToken cancellationToken
		) {
			if (this._Fails) {
				throw new HttpRequestException("health endpoint unreachable");
			}

			return Task.FromResult(new HttpResponseMessage(this._StatusCode));
		}
	}
}
