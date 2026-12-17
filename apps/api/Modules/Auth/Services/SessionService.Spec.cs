using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Services;

public sealed class SessionServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public SessionServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldExpireTheSessionAfterTheInjectedEnvironmentExpiryDays() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var userId = await StaffUserTestHelper.SeedUserAsync(dbContext);
		var user = await dbContext.User.FindAsync(userId);
		if (user is null) {
			throw new InvalidOperationException("Seeded user is missing.");
		}
		var environment = AppEnvironment.Instance;
		var service = new SessionService(dbContext, environment);

		var before = DateTime.UtcNow;
		var session = await service.CreateSessionForUser(user);

		session.ExpiresAt.Should().BeCloseTo(
			before.AddDays(environment.SESSION_EXPIRY_DAYS),
			TimeSpan.FromMinutes(1)
		);
	}
}
