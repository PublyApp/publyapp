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

// Reads the shared seeded Acme tenant; joins the Acme collection so it never
// races the classes that mutate it.
[Collection("AcmeTenantMutation")]
public sealed class FindTenantRolesForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindTenantRolesForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _Url(string query = "") {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Roles.ForTenant.Root,
			Routes.Roles.ForTenant.Find
		) + query;
	}

	private async Task<HttpResponseMessage> _GetAsync(
		string? token,
		Guid? tenantId,
		string query = ""
	) {
		using var request = new HttpRequestMessage(HttpMethod.Get, FindTenantRolesForTenantSpec._Url(query));
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		if (tenantId is { } id) {
			_ = request.WithTenantId(id);
		}
		return await this._Http.SendAsync(request);
	}

	[Fact]
	public async Task ItShouldListItsOwnRolesWithPermissionCounts() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var roleId = await this._SeedRoleAsync(acmeId, permissionCount: 2);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?limit=100");

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<FindTenantRolesAsStaffResult>();
		Assert.NotNull(result);
		var role = result.Data.Single(r => r.Id == roleId);
		role.PermissionsCount.Should().Be(2);
		role.UserAccountCount.Should().Be(0);
		role.IsFullAccess.Should().BeFalse();
	}

	// The UI shows the seeded roles under translated names ("Propriétaire", "Rôle par défaut"):
	// the search must find them by what the user reads, a customer role by its own name only.
	[Theory]
	[InlineData("Propriétaire", true)]
	[InlineData("owner", true)]
	[InlineData("Rôle par défaut", false)]
	[InlineData("Default role", false)]
	public async Task ItShouldFindTheSeededRolesByTheNameTheUiShows(string term, bool isOwner) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Roles Search {Guid.NewGuid():N}");
		await using var db = this._Fixture.OpenDb();
		var ownerId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
		var defaultId = (await RoleTestHelper.GetOrCreateDefaultTenantRoleAsync(this._Fixture, tenantId)).GetRequiredId();
		var customer = Role.CreateTenantRole(tenantId, "Chef de projet");
		await db.Context.Role.AddAsync(customer);
		await db.Context.SaveChangesAsync();
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Roles.VIEW.Key]);
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._GetAsync(token, tenantId, $"?q={Uri.EscapeDataString(term)}");

		var result = await response.Content.ReadFromJsonAsync<FindTenantRolesAsStaffResult>();
		Assert.NotNull(result);
		result.Data.Select(r => r.Id).Should().BeEquivalentTo([isOwner ? ownerId : defaultId]);
	}

	// Names are unique per tenant, so a customer role can carry a seeded name only where the seed is absent.
	[Theory]
	[InlineData("Propriétaire")]
	[InlineData("Rôle par défaut")]
	public async Task ItShouldNotFindACustomerRoleThatOnlyCarriesASeededNameByTheShownName(string term) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Roles Search {Guid.NewGuid():N}");
		await using var db = this._Fixture.OpenDb();
		await db.Context.Role.AddAsync(Role.CreateTenantRole(tenantId, SystemRoleNames.TenantFullAccess));
		await db.Context.Role.AddAsync(Role.CreateTenantRole(tenantId, SystemRoleNames.TenantDefault));
		await db.Context.SaveChangesAsync();
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Roles.VIEW.Key]);
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._GetAsync(token, tenantId, $"?q={Uri.EscapeDataString(term)}");

		var result = await response.Content.ReadFromJsonAsync<FindTenantRolesAsStaffResult>();
		Assert.NotNull(result);
		result.Data.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldNotListTheRolesOfAnotherTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var otherTenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Roles Other {Guid.NewGuid():N}"
		);
		var foreignRoleId = await this._SeedRoleAsync(otherTenantId, permissionCount: 0);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?limit=100");

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<FindTenantRolesAsStaffResult>();
		Assert.NotNull(result);
		result.Data.Should().NotContain(r => r.Id == foreignRoleId);
	}

	[Fact]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var techStartToken = await this._AuthClient.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);

		using var response = await this._GetAsync(techStartToken, acmeId);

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

		using var response = await this._GetAsync(token, acmeId);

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
				using var response = await this._GetAsync(token, acmeId);
				response.StatusCode.Should().Be(HttpStatusCode.OK);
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
				using var response = await this._GetAsync(token, acmeId);
				response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
				await response.ShouldBeProblemAsync(ResponseKeys.UserDoesNotHaveTheNecessaryPermissions);
			}
		);
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);

		using var response = await this._GetAsync(null, acmeId);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task ItShouldRejectAMalformedCursorWithBadRequest() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?cursor=not-a-guid");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.BadRequest);
	}

	[Fact]
	public async Task ItShouldRejectAnUnknownSortIdWithBadRequest() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?sort_id=not_real");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.BadRequest);
	}

	private async Task<Guid> _SeedRoleAsync(Guid tenantId, int permissionCount) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateTenantRole(
			tenantId,
			"Tenant Read Role " + Guid.NewGuid().ToString("N")[..8]
		);
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		var roleId = role.GetRequiredId();
		var keys = new[] {
			AppPermissions.Tenant.Modules.ACCESS_USERS.Key,
			AppPermissions.Tenant.Modules.ACCESS_SETTINGS.Key,
			AppPermissions.Tenant.Modules.ACCESS_BILLING.Key,
		};
		for (var i = 0; i < permissionCount; i++) {
			await db.Context.RolePermission.AddAsync(new RolePermission {
				RoleId = roleId,
				PermissionKey = keys[i % keys.Length],
			});
		}
		await db.Context.SaveChangesAsync();
		return roleId;
	}
}
