using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Infrastructure;

// #2343: the publish path flags the key it actually used, and only that one. In-process
// only, no network.
public sealed class PostgresAggregatorKeyStoreAdapterSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public PostgresAggregatorKeyStoreAdapterSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldFlagTheCurrentKeyAsInvalidWithTheSanitisedCause() {
		var tenantId = await this._SeedTenantAsync();
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var connection = await this._SeedConnectionAsync(db, tenantId, key);
		var store = scope.ServiceProvider.GetRequiredService<IAggregatorKeyStore>();
		var used = (AggregatorKeyResult.Found)await store.GetAsync(
			AggregatorKind.Zernio, connection.GetRequiredId(), CancellationToken.None
		);

		await store.FlagInvalidAsync(
			AggregatorKind.Zernio, used.ConnectionId, used.ProtectedKey,
			$"the Zernio key {key} was refused", CancellationToken.None
		);

		await db.Entry(connection).ReloadAsync();
		connection.Status.Should().Be(AggregatorConnectionStatus.Invalid);
		connection.LastError.Should().Contain("refused").And.NotContain(key);
		connection.LastCheckedAt.Should().NotBeNull();
	}

	[Fact]
	public async Task ItShouldNotFlagAKeyThatReplacedTheOneWhichGotThe401() {
		var tenantId = await this._SeedTenantAsync();
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var connection = await this._SeedConnectionAsync(db, tenantId, key);
		var store = scope.ServiceProvider.GetRequiredService<IAggregatorKeyStore>();
		var used = (AggregatorKeyResult.Found)await store.GetAsync(
			AggregatorKind.Zernio, connection.GetRequiredId(), CancellationToken.None
		);

		// A rotation lands (same row, new key) while the old key's publish is in flight.
		connection.ProtectedApiKey = this._Protect($"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}");
		await db.SaveChangesAsync();

		await store.FlagInvalidAsync(
			AggregatorKind.Zernio, used.ConnectionId, used.ProtectedKey, "old key refused",
			CancellationToken.None
		);

		await db.Entry(connection).ReloadAsync();
		connection.Status.Should().Be(AggregatorConnectionStatus.Active);
		connection.LastError.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldReturnTheSavedConnectionIdAsTheCurrentOne() {
		var tenantId = await this._SeedTenantAsync();
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var connection = await this._SeedConnectionAsync(db, tenantId, $"sk_{Guid.NewGuid():N}");
		var store = scope.ServiceProvider.GetRequiredService<IAggregatorKeyStore>();

		var current = await store.CurrentConnectionIdAsync(AggregatorKind.Zernio, CancellationToken.None);

		current.Should().Be(connection.GetRequiredId());
	}

	[Fact]
	public async Task ItShouldReturnNoCurrentConnectionWhenNoneIsSavedOrOnlyADeletedOneExists() {
		var tenantId = await this._SeedTenantAsync();
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var store = scope.ServiceProvider.GetRequiredService<IAggregatorKeyStore>();

		var none = await store.CurrentConnectionIdAsync(AggregatorKind.Zernio, CancellationToken.None);

		var connection = await this._SeedConnectionAsync(db, tenantId, $"sk_{Guid.NewGuid():N}");
		connection.IsDeleted = true;
		await db.SaveChangesAsync();
		var afterDelete = await store.CurrentConnectionIdAsync(AggregatorKind.Zernio, CancellationToken.None);

		none.Should().BeNull();
		afterDelete.Should().BeNull();
	}

	private string _Protect(string key) {
		return this._Fixture.Factory.Services
			.GetRequiredService<ICredentialProtector>()
			.Protect(key, AggregatorConnectionService.PurposeFor(AggregatorKind.Zernio));
	}

	private async Task<AggregatorConnection> _SeedConnectionAsync(
		AppDbContext db,
		Guid tenantId,
		string key
	) {
		var connection = new AggregatorConnection {
			TenantId = tenantId,
			Kind = AggregatorKind.Zernio,
			ProtectedApiKey = this._Protect(key),
			KeyHint = key[^4..],
		};
		db.AggregatorConnection.Add(connection);
		await db.SaveChangesAsync();
		return connection;
	}

	private async Task<Guid> _SeedTenantAsync() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await TenantTestHelper.SeedTenantAsync(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Aggregator Key"
		);
	}
}
