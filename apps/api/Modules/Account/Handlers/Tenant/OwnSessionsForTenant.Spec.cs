using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.Auth.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

// Covers the three own-sessions routes. Every spec seeds its own tenant and member, so
// closing sessions never races the shared seeded accounts.
public sealed class OwnSessionsForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public OwnSessionsForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _Url(string route) {
		return PathUtils.Join(Routes.Tenant.Root, Routes.Account.ForTenant.Root, route);
	}

	[Fact]
	public async Task ItShouldListOnlyMyLiveSessionsMarkTheCurrentOneAndNeverReturnATokenOrIdOfAnotherUser() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var (_, otherEmail, _) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var older = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var bystander = await this._AuthClient.LoginAsync(otherEmail, TestConstants.SeedPassword);
		await this._SetUserAgentAsync(current, "Mozilla/5.0 Chrome/120 Windows");
		await this._SeedSessionAsync(userId, tenantId, impersonation: true);
		await this._SeedSessionAsync(userId, tenantId, expired: true);

		using var response = await this._SendAsync(HttpMethod.Get, Routes.Account.ForTenant.Sessions, current, tenantId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await response.Content.ReadAsStringAsync();
		body.Should().NotContain(current).And.NotContain(older).And.NotContain(bystander);
		using var json = JsonDocument.Parse(body);
		var rows = json.RootElement.EnumerateArray().ToList();
		rows.Should().HaveCount(2, "the impersonation, expired and other users' sessions are not mine to see");
		rows.SelectMany(row => row.EnumerateObject().Select(property => property.Name))
			.Should().NotContain(name => name.Contains("token", StringComparison.OrdinalIgnoreCase));
		var currentRow = rows.Single(row => row.GetProperty("isCurrent").GetBoolean());
		currentRow.GetProperty("userAgent").GetString().Should().Be("Mozilla/5.0 Chrome/120 Windows");
		currentRow.GetProperty("lastSeenAt").ValueKind.Should().Be(JsonValueKind.String);
		currentRow.GetProperty("createdAt").ValueKind.Should().Be(JsonValueKind.String);
	}

	[Fact]
	public async Task ItShouldShowTheUserAgentSentOnTheRealLoginRoute() {
		var (tenantId, email, _) = await this._SeedMemberAsync();
		using var login = new HttpRequestMessage(HttpMethod.Post, Routes.Auth.Login) {
			Content = JsonContent.Create(new { email, password = TestConstants.SeedPassword }),
		};
		login.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone) Safari/604.1");
		using var loginResponse = await this._Http.SendAsync(login);
		loginResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		using var loginJson = JsonDocument.Parse(await loginResponse.Content.ReadAsStringAsync());
		var token = loginJson.RootElement.GetProperty("sessionToken").GetString().Required();

		using var response = await this._SendAsync(HttpMethod.Get, Routes.Account.ForTenant.Sessions, token, tenantId);

		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		json.RootElement.EnumerateArray().Should().ContainSingle()
			.Which.GetProperty("userAgent").GetString().Should().Be("Mozilla/5.0 (iPhone) Safari/604.1");
	}

	[Fact]
	public async Task ItShouldCloseOneOfMySessionsSoItStopsAuthenticatingAtOnce() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var target = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var kept = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(
			HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/{await this._IdOfAsync(target)}", current, tenantId
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._StatusOfAsync(target, tenantId)).Should().Be(HttpStatusCode.Unauthorized);
		(await this._StatusOfAsync(kept, tenantId)).Should().Be(HttpStatusCode.OK);
		(await this._StatusOfAsync(current, tenantId)).Should().Be(HttpStatusCode.OK);
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		_ = await AuditLogTestHelper.GetLatestForActionAsync(
			db, AccountAuditActions.Account.Session.Revoked, startedAt, userId
		);
	}

	[Fact]
	public async Task ItShouldAnswerNotFoundForAnotherUsersSessionAnImpersonationSessionAndAnUnknownId() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var (_, otherEmail, _) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var theirs = await this._AuthClient.LoginAsync(otherEmail, TestConstants.SeedPassword);
		var theirId = await this._IdOfAsync(theirs);
		var impersonationId = await this._SeedSessionAsync(userId, tenantId, impersonation: true);

		foreach (var id in new[] { theirId, impersonationId, Guid.NewGuid() }) {
			using var response = await this._SendAsync(
				HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/{id}", current, tenantId
			);
			response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		}

		(await this._TokenExistsAsync(theirs)).Should().BeTrue();
		(await this._SessionExistsAsync(impersonationId)).Should().BeTrue();
		using var malformed = await this._SendAsync(
			HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/not-a-guid", current, tenantId
		);
		malformed.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldRefuseToCloseTheCurrentSessionAndKeepIt() {
		var (tenantId, email, _) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._SendAsync(
			HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/{await this._IdOfAsync(current)}", current, tenantId
		);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.CurrentSessionCannotBeClosed);
		(await this._StatusOfAsync(current, tenantId)).Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldCloseEveryOtherSessionOfMineAndNothingElse() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var (_, otherEmail, _) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var otherA = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var otherB = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var bystander = await this._AuthClient.LoginAsync(otherEmail, TestConstants.SeedPassword);
		var impersonationId = await this._SeedSessionAsync(userId, tenantId, impersonation: true);
		_ = await this._SeedSessionAsync(userId, tenantId, expired: true);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(
			HttpMethod.Post, Routes.Account.ForTenant.RevokeOtherSessions, current, tenantId
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		json.RootElement.GetProperty("closedCount").GetInt32().Should().Be(2, "an already expired session is not counted");
		(await this._StatusOfAsync(otherA, tenantId)).Should().Be(HttpStatusCode.Unauthorized);
		(await this._StatusOfAsync(otherB, tenantId)).Should().Be(HttpStatusCode.Unauthorized);
		(await this._StatusOfAsync(current, tenantId)).Should().Be(HttpStatusCode.OK);
		(await this._TokenExistsAsync(bystander)).Should().BeTrue();
		(await this._SessionExistsAsync(impersonationId)).Should().BeTrue();
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		_ = await AuditLogTestHelper.GetLatestForActionAsync(
			db, AccountAuditActions.Account.Session.OthersRevoked, startedAt, userId
		);
	}

	[Fact]
	public async Task ItShouldRefuseAnonymousRequests() {
		var (tenantId, _, _) = await this._SeedMemberAsync();

		foreach (var (method, route) in new[] {
			(HttpMethod.Get, Routes.Account.ForTenant.Sessions),
			(HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/{Guid.NewGuid()}"),
			(HttpMethod.Post, Routes.Account.ForTenant.RevokeOtherSessions),
		}) {
			using var request = new HttpRequestMessage(method, OwnSessionsForTenantSpec._Url(route))
				.WithTenantId(tenantId);
			using var response = await this._Http.SendAsync(request);
			response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
		}
	}

	[Fact]
	public async Task ItShouldRefuseAnImpersonatingActorOnEveryRouteAndCloseNothing() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var ordinary = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var impersonationId = await this._SeedSessionAsync(userId, tenantId, impersonation: true);
		var impersonation = await this._TokenOfAsync(impersonationId);

		foreach (var (method, route) in new[] {
			(HttpMethod.Get, Routes.Account.ForTenant.Sessions),
			(HttpMethod.Delete, $"{Routes.Account.ForTenant.Sessions}/{await this._IdOfAsync(ordinary)}"),
			(HttpMethod.Post, Routes.Account.ForTenant.RevokeOtherSessions),
		}) {
			using var response = await this._SendAsync(method, route, impersonation, tenantId);
			response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
			await response.ShouldBeProblemAsync(ResponseKeys.OwnSessionsImpersonationRefused);
		}

		(await this._StatusOfAsync(ordinary, tenantId)).Should().Be(HttpStatusCode.OK);
	}

	private async Task<HttpResponseMessage> _SendAsync(HttpMethod method, string route, string token, Guid tenantId) {
		using var request = new HttpRequestMessage(method, OwnSessionsForTenantSpec._Url(route))
			.WithSessionToken(token).WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	// The profile route is the cheapest authenticated call: 200 while the token lives, 401 once closed.
	private async Task<HttpStatusCode> _StatusOfAsync(string token, Guid tenantId) {
		using var response = await this._SendAsync(HttpMethod.Get, Routes.Account.ForTenant.Profile, token, tenantId);
		return response.StatusCode;
	}

	private async Task<(Guid TenantId, string Email, Guid UserId)> _SeedMemberAsync() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			"Own Sessions",
			code: $"ses-{Guid.NewGuid():N}"
		);
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture, tenantId, [], emailPrefix: "own-sessions"
		);
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = await db.User.SingleAsync(u => u.Email == email);
		return (tenantId, email, user.GetRequiredId());
	}

	private async Task<Guid> _IdOfAsync(string token) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return (await db.Session.AsNoTracking().SingleAsync(s => s.Token == token)).Id.GetValueOrDefault();
	}

	private async Task<bool> _TokenExistsAsync(string token) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return await db.Session.AnyAsync(s => s.Token == token);
	}

	private async Task<string> _TokenOfAsync(Guid sessionId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return (await db.Session.AsNoTracking().SingleAsync(s => s.Id == sessionId)).Token;
	}

	private async Task<bool> _SessionExistsAsync(Guid sessionId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return await db.Session.AnyAsync(s => s.Id == sessionId);
	}

	private async Task _SetUserAgentAsync(string token, string userAgent) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		_ = await db.Session.Where(s => s.Token == token)
			.ExecuteUpdateAsync(setters => setters.SetProperty(s => s.UserAgent, userAgent));
	}

	// Direct insert: an impersonation or already-expired session has no public way to be created here.
	private async Task<Guid> _SeedSessionAsync(Guid userId, Guid tenantId, bool impersonation = false, bool expired = false) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var staffId = await db.User.Where(u => u.Email == TestConstants.StaffAdminEmail)
			.Select(u => u.Id.GetValueOrDefault()).SingleAsync();
		var session = new Session {
			UserId = userId,
			Token = $"spec-{Guid.NewGuid():N}",
			ExpiresAt = DateTime.UtcNow.AddHours(expired ? -1 : 1),
			IsImpersonation = impersonation,
			ImpersonatingStaffUserId = impersonation ? staffId : null,
			ImpersonatedTenantId = impersonation ? tenantId : null,
			ImpersonationReason = impersonation ? "own sessions spec" : null,
			ImpersonationExpiresAt = impersonation ? DateTime.UtcNow.AddHours(1) : null,
		};
		db.Session.Add(session);
		await db.SaveChangesAsync();
		return session.Id.GetValueOrDefault();
	}
}
