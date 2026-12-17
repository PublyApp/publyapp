using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Services;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Handlers.Tenant;

[Collection("AcmeTenantMutation")]
public sealed class FindTenantPermissionCatalogForTenantSpec : IClassFixture<ApiFixture> {
	private static readonly string _Url = PathUtils.Join(
		Routes.Tenant.Root,
		Routes.Permissions.ForTenant.Root,
		Routes.Permissions.ForTenant.Catalog
	);

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindTenantPermissionCatalogForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private async Task<HttpResponseMessage> _GetAsync(string? token, Guid? tenantId, string query = "") {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			FindTenantPermissionCatalogForTenantSpec._Url + query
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
	public async Task ItShouldReturnTheTenantScopeCatalogOnly() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var catalog = await response.Content
			.ReadFromJsonAsync<Dictionary<string, Dictionary<string, PermissionAsStaffItem>>>();
		Assert.NotNull(catalog);
		var keys = catalog.Values.SelectMany(group => group.Keys).ToList();
		keys.Should().Contain(AppPermissions.Tenant.Roles.VIEW.Key);
		keys.Should().OnlyContain(key => key.StartsWith("tenant.", StringComparison.Ordinal));
	}

	[Fact]
	public async Task ItShouldRejectAnUnknownLanguageWithValidationProblem() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?language=xx");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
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
}
