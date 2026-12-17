using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Moq;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Services;

// #2631: a key test never flags a key rotated while the remote check was in flight.
public sealed class AggregatorConnectionServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AggregatorConnectionServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldNotFlagAKeyRotatedWhileTheRemoteCheckRan() {
		await using var seed = this._Fixture.Factory.Services.CreateAsyncScope();
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			seed.ServiceProvider.GetRequiredService<AppDbContext>(), "Aggregator Test Race"
		);
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var protector = scope.ServiceProvider.GetRequiredService<ICredentialProtector>();
		var purpose = AggregatorConnectionService.PurposeFor(AggregatorKind.Zernio);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var connection = new AggregatorConnection {
			TenantId = tenantId,
			Kind = AggregatorKind.Zernio,
			ProtectedApiKey = protector.Protect(key, purpose),
			KeyHint = key[^4..],
		};
		db.AggregatorConnection.Add(connection);
		await db.SaveChangesAsync();
		var rotated = protector.Protect($"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}", purpose);

		var adapter = new Mock<IAggregatorAdapter>();
		adapter.SetupGet(candidate => candidate.Kind).Returns(AggregatorKind.Zernio);
		adapter
			.Setup(candidate => candidate.CheckKeyAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
			.Returns(async () => {
				// Another request rotates the key while the old one is being checked.
				await using var other = this._Fixture.Factory.Services.CreateAsyncScope();
				var otherDb = other.ServiceProvider.GetRequiredService<AppDbContext>();
				otherDb.ScopeToTenant(tenantId);
				await otherDb.AggregatorConnection
					.Where(c => c.Id == connection.Id)
					.ExecuteUpdateAsync(s => s.SetProperty(c => c.ProtectedApiKey, rotated));
				return new KeyCheck.Rejected("old key refused");
			});
		var service = new AggregatorConnectionService(db, protector, [adapter.Object]);

		var result = await service.TestAsync(AggregatorKind.Zernio, CancellationToken.None);

		var shown = result.Should().BeOfType<TestAggregatorKeyResult.Checked>().Subject.Connection;
		shown.ProtectedApiKey.Should().Be(rotated);
		shown.Status.Should().Be(AggregatorConnectionStatus.Active);
		shown.LastError.Should().BeNull();
	}
}
