using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Infrastructure.Jobs;

// Covers the O3 worker-liveness pair end to end (design §3.5): WorkerHeartbeatService's
// DB-gated file write (driven via its public WriteHeartbeatAsync, never the live loop)
// and WorkerHealthCli's --worker-health exit codes. All tests live in ONE class because
// xUnit runs a class's methods serially and the heartbeat file is a fixed CWD-relative
// path — a second parallel class would race it. Staleness is produced by backdating the
// file's mtime (File.SetLastWriteTimeUtc), never by sleeping.
public sealed class WorkerHeartbeatServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly string _HeartbeatPath = WorkerHeartbeat.ResolvePath();

	public WorkerHeartbeatServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	// --- heartbeat writer: DB probe gates the file --------------------------------

	[Fact]
	public async Task ItShouldWriteAFreshHeartbeatOnlyAfterASuccessfulDatabaseProbe() {
		this._DeleteHeartbeatFile();

		// Scope factory resolving the REAL (Testcontainers) database → SELECT 1 succeeds.
		var service = new WorkerHeartbeatService(
			this._Fixture.Factory.Services.GetRequiredService<IServiceScopeFactory>(),
			NullLogger<WorkerHeartbeatService>.Instance
		);

		await service.WriteHeartbeatAsync(CancellationToken.None);

		File.Exists(this._HeartbeatPath).Should().BeTrue("a successful DB probe writes the heartbeat");
		WorkerHeartbeat.IsFresh(this._HeartbeatPath, DateTime.UtcNow)
			.Should().BeTrue("a just-written heartbeat is inside the freshness window");
	}

	[Fact]
	public async Task ItShouldNotWriteAHeartbeatWhenTheDatabaseProbeFails() {
		this._DeleteHeartbeatFile();

		// Scope factory whose AppDbContext points at a dead endpoint → SELECT 1 fails.
		var services = new ServiceCollection();
		services.AddDbContext<AppDbContext>(options => options.UseNpgsql(
			"Host=127.0.0.1;Port=9;Database=unreachable;Username=x;Password=x;Timeout=1;"
		));
		await using var provider = services.BuildServiceProvider();

		var service = new WorkerHeartbeatService(
			provider.GetRequiredService<IServiceScopeFactory>(),
			NullLogger<WorkerHeartbeatService>.Instance
		);

		var act = async () => await service.WriteHeartbeatAsync(CancellationToken.None);

		await act.Should().ThrowAsync<Exception>("the DB probe cannot reach the endpoint");
		File.Exists(this._HeartbeatPath).Should().BeFalse(
			"the heartbeat must reflect DB reachability — a failed probe writes nothing, "
			+ "letting the file go stale so --worker-health reports unhealthy"
		);
	}

	// --- --worker-health CLI: exit 0 fresh / 1 stale / 1 missing ------------------

	[Fact]
	public async Task ItShouldExitHealthyFromTheWorkerHealthCliWhenTheHeartbeatIsFresh() {
		await WorkerHeartbeat.TouchAsync(this._HeartbeatPath, DateTime.UtcNow, CancellationToken.None);

		var exitCode = CliExitCode.Run(
			() => WorkerHealthCli.TryRun([WorkerHealthCli.HealthArg])
		);

		exitCode.Should().Be(WorkerHealthCli.HealthyExitCode);
	}

	[Fact]
	public async Task ItShouldExitUnhealthyFromTheWorkerHealthCliWhenTheHeartbeatIsStale() {
		await WorkerHeartbeat.TouchAsync(this._HeartbeatPath, DateTime.UtcNow, CancellationToken.None);
		// Backdate the mtime just past the 60 s freshness window — no sleeping.
		File.SetLastWriteTimeUtc(
			this._HeartbeatPath,
			DateTime.UtcNow - WorkerHeartbeat.FreshnessWindow - TimeSpan.FromSeconds(5)
		);

		var exitCode = CliExitCode.Run(
			() => WorkerHealthCli.TryRun([WorkerHealthCli.HealthArg])
		);

		exitCode.Should().Be(WorkerHealthCli.UnhealthyExitCode);
	}

	[Fact]
	public void ItShouldExitUnhealthyFromTheWorkerHealthCliWhenTheHeartbeatFileIsMissing() {
		this._DeleteHeartbeatFile();

		var exitCode = CliExitCode.Run(
			() => WorkerHealthCli.TryRun([WorkerHealthCli.HealthArg])
		);

		exitCode.Should().Be(WorkerHealthCli.UnhealthyExitCode);
	}

	[Fact]
	public void ItShouldNotHandleArgsOtherThanWorkerHealth() {
		// Guards the CLI dispatch seam: anything else must fall through to the host.
		WorkerHealthCli.TryRun(["seed-bulk"]).Should().BeFalse();
		WorkerHealthCli.TryRun([]).Should().BeFalse();
	}

	// --- heartbeat file: created once, then only the timestamp moves --------------

	[Fact]
	public async Task ItShouldCreateTheHeartbeatFileWhenItIsMissing() {
		this._DeleteHeartbeatFile();

		await WorkerHeartbeat.TouchAsync(this._HeartbeatPath, DateTime.UtcNow, CancellationToken.None);

		File.Exists(this._HeartbeatPath).Should().BeTrue();
		WorkerHeartbeat.IsFresh(this._HeartbeatPath, DateTime.UtcNow).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldOnlyMoveTheTimestampWhenTheHeartbeatFileAlreadyExists() {
		this._DeleteHeartbeatFile();
		await WorkerHeartbeat.TouchAsync(this._HeartbeatPath, DateTime.UtcNow, CancellationToken.None);
		var bodyBefore = await File.ReadAllTextAsync(this._HeartbeatPath);
		File.SetLastWriteTimeUtc(
			this._HeartbeatPath,
			DateTime.UtcNow - WorkerHeartbeat.FreshnessWindow - TimeSpan.FromSeconds(5)
		);
		WorkerHeartbeat.IsFresh(this._HeartbeatPath, DateTime.UtcNow).Should().BeFalse();

		await WorkerHeartbeat.TouchAsync(this._HeartbeatPath, DateTime.UtcNow, CancellationToken.None);

		(await File.ReadAllTextAsync(this._HeartbeatPath)).Should().Be(bodyBefore, "a beat must not rewrite the file");
		WorkerHeartbeat.IsFresh(this._HeartbeatPath, DateTime.UtcNow).Should().BeTrue();
	}

	// --- helpers -------------------------------------------------------------------

	private void _DeleteHeartbeatFile() {
		if (File.Exists(this._HeartbeatPath)) {
			File.Delete(this._HeartbeatPath);
		}
	}
}
