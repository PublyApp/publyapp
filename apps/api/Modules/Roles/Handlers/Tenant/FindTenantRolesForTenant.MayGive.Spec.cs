using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

// Own tenant per spec: it never touches the shared Acme data.
public sealed class FindTenantRolesForTenantMayGiveSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly TestAuthClient _AuthClient;

	public FindTenantRolesForTenantMayGiveSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._AuthClient = new TestAuthClient(fixture.HttpClient);
	}

	// Sophie manages members but holds no billing permission.
	[Fact]
	public async Task ItShouldFlagOnlyTheRolesWithinTheMembersPermissions() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"May give {Guid.NewGuid():N}");
		var sophie = await this._SeedMemberAsync(tenantId, [AppPermissions.Tenant.Roles.VIEW.Key, AppPermissions.Tenant.Members.MANAGE.Key], owner: false);
		var billing = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Members.MANAGE.Key, AppPermissions.Tenant.Modules.ACCESS_BILLING.Key]);
		var within = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Members.MANAGE.Key]);
		var empty = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture, tenantId, []);
		var ownerRole = await this._OwnerRoleAsync(tenantId);

		var flags = await this._ListAsync(sophie, tenantId);

		flags[billing].Should().BeFalse();
		flags[within].Should().BeTrue();
		flags[empty].Should().BeTrue();
		flags[ownerRole].Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldLetAnOwnerGiveEveryRole() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"May give {Guid.NewGuid():N}");
		var owner = await this._SeedMemberAsync(tenantId, [], owner: true);
		var billing = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Modules.ACCESS_BILLING.Key]);
		var ownerRole = await this._OwnerRoleAsync(tenantId);

		var flags = await this._ListAsync(owner, tenantId);

		flags[billing].Should().BeTrue();
		flags[ownerRole].Should().BeTrue();
	}

	private async Task<Dictionary<Guid, bool>> _ListAsync(string token, Guid tenantId) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			PathUtils.Join(Routes.Tenant.Root, Routes.Roles.ForTenant.Root, Routes.Roles.ForTenant.Find) + "?limit=100"
		);
		_ = request.WithSessionToken(token);
		_ = request.WithTenantId(tenantId);
		using var response = await this._Fixture.HttpClient.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<FindTenantRolesForTenantResult>();
		Assert.NotNull(result);
		return result.Data.ToDictionary(r => r.Id, r => r.MayGive);
	}

	private async Task<string> _SeedMemberAsync(Guid tenantId, string[] permissionKeys, bool owner) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, permissionKeys);
		if (owner) {
			await using var db = this._Fixture.OpenDb();
			var userId = await db.Context.User.Where(u => u.Email == email).Select(u => u.GetRequiredId()).SingleAsync();
			await TenantUserTestHelper.SetFullAccessAsync(this._Fixture, tenantId, userId, true);
		}
		return await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
	}

	private async Task<Guid> _OwnerRoleAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		return await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
	}
}
