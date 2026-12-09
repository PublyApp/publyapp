using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Impersonations.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

using AppRoutes = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// An impersonation token is valid only for the tenant chosen when it was started, on
/// the real request path (session filter), whichever other tenant the user belongs to.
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
		var (_, tenantB, _) = await this._SeedUserInTwoTenantsAsync();
		var token = await new TestAuthClient(this._Http).LoginAsAcmeAdminAsync();
		var (_, acmeId) = await new TestAuthClient(this._Http)
			.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

		using var tenantResponse = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, acmeId);
		using var userResponse = await this._SendAsync(AppRoutes.Auth.GetUserAuthData, token, null);
		using var otherTenantResponse = await this._SendAsync(ImpersonationTenantBindingSpec._TenantRoute(), token, tenantB);

		tenantResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		userResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		// Not a member of tenant B: the tenant filter answers, not the session filter.
		otherTenantResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldInvalidateTheSessionWhenTheMembershipOfItsTenantIsDeletedButAnotherSurvives() {
		var (tenantA, _, userId) = await this._SeedUserInTwoTenantsAsync();
		var token = await this._StartImpersonationAsync(tenantA, userId);
		await using (var db = SpecDbHelper.CreateDbContext(this._Fixture)) {
			_ = await db.Database.ExecuteSqlAsync(
				$"UPDATE user_accounts SET is_deleted = true WHERE user_id = {userId} AND tenant_id = {tenantA}"
			);
		}

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var service = new ImpersonationService(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(),
			new Microsoft.AspNetCore.Http.HttpContextAccessor(),
			NullLogger<ImpersonationService>.Instance
		);

		(await service.ValidateImpersonationSessionAsync(token, CancellationToken.None)).Should().BeFalse();
	}

	private async Task<HttpResponseMessage> _SendAsync(string url, string token, Guid? tenantId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(token);
		if (tenantId is Guid id) {
			_ = request.WithTenantId(id);
		}
		return await this._Http.SendAsync(request);
	}

	private async Task<(Guid TenantA, Guid TenantB, Guid UserId)> _SeedUserInTwoTenantsAsync() {
		var tenantA = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, "Bind A", code: $"bind-a-{Guid.NewGuid():N}", maxUsers: 100);
		var tenantB = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, "Bind B", code: $"bind-b-{Guid.NewGuid():N}", maxUsers: 100);
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture, tenantA, $"bind-user-{Guid.NewGuid():N}@example.com", "Bind", "User");
		await TenantUserTestHelper.AttachTenantAccountAsync(this._Fixture, tenantB, userId);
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
