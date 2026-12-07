using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Services;

// #2343: flagging a rejected key must not touch the key that replaced it while the call
// was in flight. In-process fake aggregator only, no network.
public sealed class AggregatorConnectionServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AggregatorConnectionServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldNotFlagAKeyThatReplacedTheOneWhichGotThe401() {
		var tenantId = await this._SeedTenantAsync();
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var fake = this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
		fake.ValidKeys.Add(key);
		AggregatorKeyResult.Found used;
		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
			var service = scope.ServiceProvider.GetRequiredService<AggregatorConnectionService>();
			(await service.SaveAsync(AggregatorKind.Zernio, key, CancellationToken.None))
				.Should().BeOfType<SaveAggregatorKeyResult.Saved>();
			used = (AggregatorKeyResult.Found)await service.ReadKeyAsync(
				AggregatorKind.Zernio, null, CancellationToken.None
			);
		}

		// A rotation lands while the old key's publish is in flight.
		var rotated = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		fake.ValidKeys.Add(rotated);
		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
			var service = scope.ServiceProvider.GetRequiredService<AggregatorConnectionService>();
			(await service.SaveAsync(AggregatorKind.Zernio, rotated, CancellationToken.None))
				.Should().BeOfType<SaveAggregatorKeyResult.Saved>();
			await service.FlagInvalidAsync(
				AggregatorKind.Zernio, used.ConnectionId, used.ProtectedKey, "old key refused",
				CancellationToken.None
			);
		}

		await using var check = this._Fixture.Factory.Services.CreateAsyncScope();
		check.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
		var connection = await check.ServiceProvider.GetRequiredService<AppDbContext>()
			.AggregatorConnection.SingleAsync(candidate => candidate.Kind == AggregatorKind.Zernio);
		connection.Status.Should().Be(AggregatorConnectionStatus.Active);
	}

	private async Task<Guid> _SeedTenantAsync() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await TenantTestHelper.SeedTenantAsync(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Aggregator Key"
		);
	}
}
