using System.Net;
using System.Text.Json;

using FluentAssertions;


using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

/// <summary>
/// Proves GET /auth/user-auth-data carries `tenantPermissionKeys` — the
/// EFFECTIVE tenant permission set (C3 A4): `"*"` for a tenant member holding
/// the full-access `Owner` role (the #861 full-access bypass, whose raw
/// role-derived set is empty), and exactly the assigned role keys for a
/// member without that role.
///
/// The private role helpers are copied verbatim from
/// TenantPermissionFilter.Spec.cs — they are private there, so this spec
/// cannot reuse them (issue #1447 follow-up).
/// </summary>
public sealed class GetUserAuthDataSpec : IClassFixture<ApiFixture> {
	private const string _UserAuthDataEndpoint = "/auth/user-auth-data";

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public GetUserAuthDataSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldExposeWildcardSentinelForSeededTenantAdmin() {
		// Seeded Acme admin holds the tenant `Owner` full-access role (the #861
		// scenario proven in TenantPermissionFilter.Spec.cs): the effective set comes
		// from the full-access role, which this endpoint materialises as "*".
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			$"{GetUserAuthDataSpec._UserAuthDataEndpoint}?tenant_id={acmeId}",
			acmeAdminToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
		var keys = payload.GetProperty("tenantPermissionKeys")
			.EnumerateArray()
			.Select(k => k.GetString())
			.ToList();

		keys.Should().BeEquivalentTo(["*"]);
	}

	[Fact]
	public async Task ItShouldExposeRoleDerivedKeysWithoutWildcardForNonAdminHolder() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var createdRoleIds = new List<Guid>();

		try {
			var roleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
				acmeId,
				[AppPermissions.Tenant.Posts.VIEW.Key],
				"GetUserAuthData Spec",
				"Created for GetUserAuthData permission assertions"
			);
			createdRoleIds.Add(roleId);

			await RoleTestHelper.AssignRoleToTenantUserAsync(
				this._Fixture,
				TestConstants.AcmeUserEmail,
				acmeId,
				createdRoleIds,
				"Expected tenant user account to exist for GetUserAuthData permission test"
			);

			var acmeUserToken = await this._AuthClient.LoginAsync(
				TestConstants.AcmeUserEmail,
				TestConstants.SeedPassword
			);

			using var response = await this._Http.SendWithSessionAsync(
				HttpMethod.Get,
				$"{GetUserAuthDataSpec._UserAuthDataEndpoint}?tenant_id={acmeId}",
				acmeUserToken
			);

			response.StatusCode.Should().Be(HttpStatusCode.OK);

			var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
			var keys = payload.GetProperty("tenantPermissionKeys")
				.EnumerateArray()
				.Select(k => k.GetString())
				.ToList();

			keys.Should().BeEquivalentTo(["tenant.posts.view"]);
		} finally {
			await RoleTestHelper.CleanupTenantRoleArtifactsAsync(this._Fixture, createdRoleIds);
		}
	}

	[Fact]
	public async Task ItShouldExposeEmptyKeysWithoutTenantScope() {
		// The endpoint sits behind session auth only: without ?tenant_id= there
		// is no scope to resolve permissions in, so the payload gates everything
		// closed with an empty array (never null).
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			GetUserAuthDataSpec._UserAuthDataEndpoint,
			acmeAdminToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
		payload.TryGetProperty("tenantPermissionKeys", out var keys).Should().BeTrue();
		keys.ValueKind.Should().Be(JsonValueKind.Array);
		keys.GetArrayLength().Should().Be(0);
	}
}
