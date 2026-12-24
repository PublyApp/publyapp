using System.Net;
using System.Text.Json;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

/// <summary>
/// Proves the unscoped GET /auth/user-auth-data returns the authenticated
/// user's identity fields and never exposes the removed tenant permission set.
/// </summary>
public sealed class GetUserAuthDataSpec : IClassFixture<ApiFixture> {
	private const string _UserAuthDataEndpoint = "/auth/user-auth-data";

	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public GetUserAuthDataSpec(ApiFixture fixture) {
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldReturnTheAuthenticatedUsersIdentity() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			GetUserAuthDataSpec._UserAuthDataEndpoint,
			acmeAdminToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
		payload.GetProperty("id").GetGuid().Should().NotBeEmpty();
		payload.GetProperty("email").GetString().Should().Be(TestConstants.AcmeAdminEmail);
		payload.TryGetProperty("tenantPermissionKeys", out _).Should().BeFalse();
	}
}
