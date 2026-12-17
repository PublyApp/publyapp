using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Impersonations.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

using AppRoutes = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// An impersonation token is valid only for the tenant chosen when it was started, through the
/// real HTTP pipeline (rate-limit middleware included), whichever other tenant the user belongs to.
/// </summary>
public sealed class ImpersonationTenantBindingSpec : IClassFixture<ApiFixture> {
	private static string _TenantRoute() {
		return PathUtils.Join(
			AppRoutes.Tenant.Root,
			AppRoutes.Account.ForTenant.Root,
			AppRoutes.Account.ForTenant.Profile
		);
	}

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;

	public ImpersonationTenantBindingSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
	}

	[Fact]
	public async Task ItShouldAcceptTheImpersonationTokenOnItsOwnTenant() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		using var response = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantA);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldRefuseTheImpersonationTokenOnAnotherTenantTheUserBelongsTo() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		using var response = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantB);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseTheImpersonationTokenOnAUserLevelRoute() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		using var response = await this._SendAsync(AppRoutes.Auth.GetUserAuthData, token, null);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseAnImpersonationSessionWithoutARecordedTenant() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);
		await using (var db = SpecDbHelper.CreateDbContext(this._Fixture)) {
			_ = await db.Database.ExecuteSqlAsync(
				$"UPDATE sessions SET impersonated_tenant_id = NULL WHERE token = {token}"
			);
		}

		using var response = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantA);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldLeaveOrdinarySessionsUnrestrictedAcrossTenants() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._OrdinarySessionAsync(userId);

		using var tenantAResponse = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantA);
		using var tenantBResponse = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantB);
		using var userResponse = await this._SendAsync(AppRoutes.Auth.GetUserAuthData, token, null);

		tenantAResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		tenantBResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		userResponse.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldListOnlyTheImpersonatedTenantOnUserLevelRoutes() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		var tenants = await this._GetTenantIdsAsync(AppRoutes.Auth.GetUserTenants, token, tenantA);
		var picker = await this._GetTenantIdsAsync(AppRoutes.Auth.GetUserTenantsForPicker, token, tenantA);

		tenants.Should().Equal(tenantA);
		picker.Should().Equal(tenantA);
		tenants.Should().NotContain(tenantB);
	}

	[Fact]
	public async Task ItShouldRefuseTheImpersonationTokenWhenTheMembershipOfItsTenantIsDeleted() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);
		await using (var db = SpecDbHelper.CreateDbContext(this._Fixture)) {
			_ = await db.Database.ExecuteSqlAsync(
				$"UPDATE user_accounts SET is_deleted = true WHERE user_id = {userId} AND tenant_id = {tenantA}"
			);
		}

		using var response = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantA);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseAScopeAuthDataRequestForAnotherTenantThanTheBoundOne() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		using var other = await this._SendAsync($"{AppRoutes.Auth.GetScopeAuthData}?scope={tenantB}", token, tenantA);
		using var own = await this._SendAsync($"{AppRoutes.Auth.GetScopeAuthData}?scope={tenantA}", token, tenantA);

		other.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		own.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldNotConfirmARedirectHintForAnotherMemberTenant() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var impersonation = await this._StartImpersonationAsync(tenantA, userId);
		var ordinary = await this._OrdinarySessionAsync(userId);

		var bound = await this._GetRedirectCodeAsync(impersonation, tenantA, tenantB);
		var unrestricted = await this._GetRedirectCodeAsync(ordinary, tenantA, tenantB);

		bound.Should().Be(tenantA.ToString());
		unrestricted.Should().Be(tenantB.ToString());
	}

	[Fact]
	public async Task ItShouldGiveNoPermissionToAnotherTenantThanTheBoundOneOnUserAuthData() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync(fullAccessInSecondTenant: true);
		var impersonation = await this._StartImpersonationAsync(tenantA, userId);
		var ordinary = await this._OrdinarySessionAsync(userId);

		var bound = await this._GetPermissionKeysAsync(impersonation, tenantA, tenantB);
		var unrestricted = await this._GetPermissionKeysAsync(ordinary, tenantA, tenantB);

		bound.Should().BeEmpty();
		unrestricted.Should().NotBeEmpty();
	}

	[Fact]
	public async Task ItShouldRefuseTheImpersonationTokenOnTheStaffSurface() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		await this._GrantFullAccessStaffAccountAsync(userId);
		var impersonation = await this._StartImpersonationAsync(tenantA, userId);
		var ordinary = await this._OrdinarySessionAsync(userId);
		var staffRoute = PathUtils.Join(AppRoutes.Staff.Root, AppRoutes.Roles.ForStaff.Root, AppRoutes.Roles.ForStaff.Find);

		using var staffGroup = await this._SendAsync(staffRoute, impersonation, tenantA);
		using var staffScope = await this._SendAsync($"{AppRoutes.Auth.GetScopeAuthData}?scope=staff", impersonation, tenantA);
		using var staffForOrdinary = await this._SendAsync(staffRoute, ordinary, null);
		using var staffScopeForOrdinary = await this._SendAsync($"{AppRoutes.Auth.GetScopeAuthData}?scope=staff", ordinary, null);

		staffGroup.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		staffScope.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		staffForOrdinary.StatusCode.Should().Be(HttpStatusCode.OK);
		staffScopeForOrdinary.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private async Task<string?> _GetRedirectCodeAsync(string token, Guid headerTenant, Guid hint) {
		using var response = await this._SendAsync($"{AppRoutes.Auth.GetRedirectCode}?tenant_id={hint}", token, headerTenant);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		using var json = await System.Text.Json.JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
		return json.RootElement.GetProperty("redirectCode").GetString();
	}

	private async Task<List<string>> _GetPermissionKeysAsync(string token, Guid headerTenant, Guid queryTenant) {
		using var response = await this._SendAsync($"{AppRoutes.Auth.GetUserAuthData}?tenant_id={queryTenant}", token, headerTenant);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		using var json = await System.Text.Json.JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
		return json.RootElement.GetProperty("tenantPermissionKeys").EnumerateArray()
			.Select(key => key.GetString() ?? string.Empty)
			.ToList();
	}

	private async Task _GrantFullAccessStaffAccountAsync(Guid userId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var staffAccount = UserAccount.CreateStaffAccount(userId);
		_ = await db.UserAccount.AddAsync(staffAccount);
		await db.SaveChangesAsync();
		var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db);
		await FullAccessRoleTestHelper.AssignAsync(db, staffAccount.GetRequiredId(), roleId);
	}

	private async Task<List<Guid>> _GetTenantIdsAsync(string url, string token, Guid tenantId) {
		using var response = await this._SendAsync(url, token, tenantId);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		using var json = await System.Text.Json.JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
		return json.RootElement.GetProperty("tenants").EnumerateArray()
			.Select(t => t.GetProperty("id").GetGuid())
			.ToList();
	}

	[Fact]
	public async Task ItShouldNotShareAnotherTenantRateLimitBucketWithAnImpersonationSession() {
		var (tenantA, tenantB, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);

		(await this._RateLimitTenantKeyAsync(token, tenantB)).Should().StartWith("unverified:");
		(await this._RateLimitTenantKeyAsync(token, tenantA)).Should().Be(tenantA.ToString("D"));
	}

	// The tenant half of the tenant rate-limit partition, as the limiter middleware would set it.
	private async Task<string> _RateLimitTenantKeyAsync(string token, Guid claimedTenant) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var sessionData = await scope.ServiceProvider.GetRequiredService<ISessionService>().GetSessionByToken(token);
		Assert.NotNull(sessionData);
		var context = new Microsoft.AspNetCore.Http.DefaultHttpContext { RequestServices = scope.ServiceProvider };
		context.Connection.RemoteIpAddress = System.Net.IPAddress.Loopback;
		context.Request.Headers[AppEnvironment.Instance.TENANT_ID_HEADER_KEY] = claimedTenant.ToString("D");
		await TenantClaimVerifier.VerifyAsync(context, sessionData);
		return ApiRateLimitPartitionKeys.GetTenant(context);
	}

	private async Task<string> _OrdinarySessionAsync(Guid userId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var user = await db.User.SingleAsync(u => u.Id == userId);
		var session = await scope.ServiceProvider.GetRequiredService<ISessionService>().CreateSessionForUser(user);
		return session.Token;
	}

	private async Task<HttpResponseMessage> _SendAsync(string url, string token, Guid? tenantId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(token);
		if (tenantId is Guid id) {
			_ = request.WithTenantId(id);
		}
		return await this._Http.SendAsync(request);
	}

	private async Task<(Guid TenantA, Guid TenantB, Guid UserId)> _SeedUserInTwoTenantsAsync(
		bool fullAccessInSecondTenant = false
	) {
		var tenantA = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, "Bind A", code: $"bind-a-{Guid.NewGuid():N}", maxUsers: 100);
		var tenantB = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, "Bind B", code: $"bind-b-{Guid.NewGuid():N}", maxUsers: 100);
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture, tenantA, $"bind-user-{Guid.NewGuid():N}@example.com", "Bind", "User");
		await TenantUserTestHelper.AttachTenantAccountAsync(
			this._Fixture, tenantB, userId, fullAccess: fullAccessInSecondTenant);
		return (tenantA, tenantB, userId);
	}

	private async Task<string> _StartImpersonationAsync(Guid tenantId, Guid expectedUserId) {
		await using var staffDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var staff = new User {
			Email = $"bind-staff-{Guid.NewGuid():N}@example.com",
			Password = PasswordUtils.HashPassword("unused-password"),
			FirstName = "Staff",
			LastName = "Actor",
			Status = UserStatus.Active,
			IsVerified = true
		};
		staffDb.User.Add(staff);
		await staffDb.SaveChangesAsync();

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var service = new ImpersonationService(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(),
			new Microsoft.AspNetCore.Http.HttpContextAccessor(),
			NullLogger<ImpersonationService>.Instance
		);
		var session = await service.CreateImpersonationSessionAsync(
			new CreateImpersonationSessionArgs(tenantId, staff.GetRequiredId(), "binding spec"),
			CancellationToken.None
		);
		session.UserId.Should().Be(expectedUserId);
		return session.Token;
	}
}
