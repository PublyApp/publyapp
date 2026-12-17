using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Entities;

using Xunit;

using UserNs = PublyApp.Api.Modules.Users.Entities;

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
		var service = SessionServiceSpec._NewService(dbContext, null);

		var before = DateTime.UtcNow;
		var session = await service.CreateSessionForUser(user);

		session.ExpiresAt.Should().BeCloseTo(
			before.AddDays(environment.SESSION_EXPIRY_DAYS),
			TimeSpan.FromMinutes(1)
		);
	}

	[Fact]
	public async Task ItShouldStoreTheUserAgentOfTheRequestThatOpenedTheSession() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var user = await SessionServiceSpec._SeedUserAsync(dbContext);

		var session = await SessionServiceSpec._NewService(dbContext, "Mozilla/5.0 Chrome/120 Windows")
			.CreateSessionForUser(user);

		session.UserAgent.Should().Be("Mozilla/5.0 Chrome/120 Windows");
		session.LastSeenAt.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldStoreNoUserAgentWhenTheRequestSentNone() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var user = await SessionServiceSpec._SeedUserAsync(dbContext);

		var withoutHeader = await SessionServiceSpec._NewService(dbContext, null).CreateSessionForUser(user);
		var blank = await SessionServiceSpec._NewService(dbContext, "   ").CreateSessionForUser(user);

		withoutHeader.UserAgent.Should().BeNull();
		blank.UserAgent.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldTruncateAnOversizedUserAgent() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var user = await SessionServiceSpec._SeedUserAsync(dbContext);

		var session = await SessionServiceSpec._NewService(dbContext, new string('a', 5000))
			.CreateSessionForUser(user);

		await using var reread = SpecDbHelper.CreateDbContext(this._Fixture);
		var stored = await reread.Session.AsNoTracking().SingleAsync(s => s.Token == session.Token);
		stored.UserAgent.Should().HaveLength(Session.UserAgentMaxLength);
	}

	[Fact]
	public async Task ItShouldRefreshLastSeenAtMostOncePerInterval() {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var user = await SessionServiceSpec._SeedUserAsync(dbContext);
		var service = SessionServiceSpec._NewService(dbContext, null);
		var session = await service.CreateSessionForUser(user);

		_ = await service.GetSessionByToken(session.Token);
		var first = await this._LastSeenAsync(session.Token);
		first.Should().NotBeNull("the first authenticated request stamps the session");

		var recent = DateTime.UtcNow.AddMinutes(-1);
		await this._SetLastSeenAsync(session.Token, recent);
		_ = await service.GetSessionByToken(session.Token);
		(await this._LastSeenAsync(session.Token)).Should().BeCloseTo(recent, TimeSpan.FromSeconds(1));

		await this._SetLastSeenAsync(session.Token, DateTime.UtcNow.AddMinutes(-10));
		_ = await service.GetSessionByToken(session.Token);
		(await this._LastSeenAsync(session.Token)).Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromSeconds(30));
	}

	private static SessionService _NewService(AppDbContext dbContext, string? userAgent) {
		var http = new DefaultHttpContext();
		if (userAgent is not null) {
			http.Request.Headers.UserAgent = userAgent;
		}

		return new SessionService(
			dbContext,
			AppEnvironment.Instance,
			new HttpContextAccessor { HttpContext = http },
			NullLogger<SessionService>.Instance
		);
	}

	private static async Task<UserNs.User> _SeedUserAsync(AppDbContext dbContext) {
		var userId = await StaffUserTestHelper.SeedUserAsync(dbContext);
		var user = await dbContext.User.SingleAsync(u => u.Id == userId);
		// A new user is suspended by default, and a suspended user never authenticates.
		user.Status = UserNs.UserStatus.Active;
		await dbContext.SaveChangesAsync();
		return user;
	}

	private async Task<DateTime?> _LastSeenAsync(string token) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return await db.Session.AsNoTracking()
			.Where(s => s.Token == token)
			.Select(s => s.LastSeenAt)
			.SingleAsync();
	}

	private async Task _SetLastSeenAsync(string token, DateTime value) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		_ = await db.Session.Where(s => s.Token == token)
			.ExecuteUpdateAsync(setters => setters.SetProperty(s => s.LastSeenAt, value));
	}
}
