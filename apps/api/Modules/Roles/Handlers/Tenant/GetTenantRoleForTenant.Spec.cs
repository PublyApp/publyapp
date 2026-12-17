using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Entities;

using Xunit;


namespace PublyApp.Api.Modules.Roles.Handlers.Tenant;

[Collection("AcmeTenantMutation")]
public sealed class GetTenantRoleForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public GetTenantRoleForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _Url(string roleId) {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Roles.ForTenant.Root,
			Routes.Roles.ForTenant.Get.Replace("{roleId}", roleId, StringComparison.Ordinal)
		);
	}

	private async Task<HttpResponseMessage> _GetAsync(string? token, Guid? tenantId, string roleId) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			GetTenantRoleForTenantSpec._Url(roleId)
		);
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		if (tenantId is { } id) {
			_ = request.WithTenantId(id);
		}
		return await this._Http.SendAsync(request);
	}

	[Fact]
	public async Task ItShouldReturnThePermissionKeysOfARoleOfItsTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var roleId = await this._SeedRoleAsync(acmeId);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, roleId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<GetTenantRoleForTenantResponse>();
		Assert.NotNull(result);
		result.PermissionKeys.Should().Equal(AppPermissions.Tenant.Modules.ACCESS_USERS.Key);
		result.Role.Id.Should().Be(roleId);
		result.Role.IsFullAccess.Should().BeFalse();
		result.Role.Name.Should().StartWith("Tenant Perms Role ");
	}

	[Fact]
	public async Task ItShouldReturnTheFullAccessRoleWithItsNameAndNoStoredKeys() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var roleId = await this._SeedRoleAsync(acmeId, isFullAccess: true, withPermission: false);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, roleId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<GetTenantRoleForTenantResponse>();
		Assert.NotNull(result);
		result.Role.IsFullAccess.Should().BeTrue();
		result.Role.Name.Should().StartWith("Tenant Perms Role ");
		result.PermissionKeys.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldReturnNotFoundForARoleOfAnotherTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var otherTenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Role Perms Other {Guid.NewGuid():N}"
		);
		var foreignRoleId = await this._SeedRoleAsync(otherTenantId);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, foreignRoleId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await response.ShouldBeProblemAsync(ResponseKeys.NotFound);
	}

	[Fact]
	public async Task ItShouldRejectAMalformedRoleIdWithBadRequest() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "not-a-guid");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Fact]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var techStartToken = await this._AuthClient.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);

		using var response = await this._GetAsync(techStartToken, acmeId, Guid.NewGuid().ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync("forbidden");
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForAMemberWithoutRolesView() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsync(
			TestConstants.AcmeUserEmail,
			TestConstants.SeedPassword
		);

		using var response = await this._GetAsync(token, acmeId, Guid.NewGuid().ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.UserDoesNotHaveTheNecessaryPermissions);
	}

	[Fact]
	public async Task ItShouldAllowAMemberHoldingOnlyRolesView() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);

		await RoleTestHelper.WithAcmeMemberHoldingOnlyAsync(
			this._Fixture,
			this._AuthClient,
			acmeId,
			AppPermissions.Tenant.Roles.VIEW.Key,
			async token => {
				using var response = await this._GetAsync(token, acmeId, Guid.NewGuid().ToString());
				// Past the permission gate the unknown role id answers 404, not 403.
				response.StatusCode.Should().Be(HttpStatusCode.NotFound);
			}
		);
	}

	[Fact]
	public async Task ItShouldRefuseAMemberHoldingAnotherPermissionButNotRolesView() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);

		await RoleTestHelper.WithAcmeMemberHoldingOnlyAsync(
			this._Fixture,
			this._AuthClient,
			acmeId,
			AppPermissions.Tenant.Members.VIEW.Key,
			async token => {
				using var response = await this._GetAsync(token, acmeId, Guid.NewGuid().ToString());
				response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
				await response.ShouldBeProblemAsync(ResponseKeys.UserDoesNotHaveTheNecessaryPermissions);
			}
		);
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);

		using var response = await this._GetAsync(null, acmeId, Guid.NewGuid().ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	private async Task<Guid> _SeedRoleAsync(
		Guid tenantId,
		bool isFullAccess = false,
		bool withPermission = true
	) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateTenantRole(
			tenantId,
			"Tenant Perms Role " + Guid.NewGuid().ToString("N")[..8],
			isFullAccess: isFullAccess
		);
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		var roleId = role.GetRequiredId();
		if (!withPermission) {
			return roleId;
		}
		await db.Context.RolePermission.AddAsync(new RolePermission {
			RoleId = roleId,
			PermissionKey = AppPermissions.Tenant.Modules.ACCESS_USERS.Key,
		});
		await db.Context.SaveChangesAsync();
		return roleId;
	}
}
