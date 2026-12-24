using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// The "customer users" routes act on a shared identity. A person who also holds a live staff
/// account (a former customer now on the staff) must not be reachable through them: they would
/// go around the checks of the staff routes.
/// </summary>
public sealed class TenantUserRoutesRefuseStaffAccountsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantUserRoutesRefuseStaffAccountsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData("GET", "")]
	[InlineData("PATCH", "/email")]
	[InlineData("PATCH", "")]
	[InlineData("POST", "/suspend")]
	[InlineData("POST", "/reactivate")]
	public async Task ItShouldTreatAUserWithALiveStaffAccountAsNotFound(string method, string suffix) {
		var userId = await this._SeedCustomerWithStaffAccountAsync();
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var request = new HttpRequestMessage(
			new HttpMethod(method), $"/staff/tenant-users/{userId}{suffix}"
		).WithSessionToken(token);
		if (method == "PATCH") {
			object body = suffix == "/email"
				? new { email = $"x-{Guid.NewGuid():N}@example.com" }
				: new { firstName = "X" };
			request.Content = JsonContent.Create(body);
		}

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task ItShouldNotEditAStaffAccountThroughTheTenantMembersRoute() {
		var tenantId = await this._GetAcmeIdAsync();
		var userId = await this._SeedCustomerWithStaffAccountAsync();
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var request = new HttpRequestMessage(
			HttpMethod.Patch, $"/staff/tenants/{tenantId}/users/{userId}"
		).WithSessionToken(token);
		request.Content = JsonContent.Create(new { firstName = "Changed" });

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await using var db = this._Fixture.OpenDb();
		(await db.Context.User.AsNoTracking().FirstAsync(user => user.Id == userId))
			.FirstName.Should().NotBe("Changed");
	}

	[Fact]
	public async Task ItShouldStillServeACustomerWithoutAStaffAccount() {
		var tenantId = await this._GetAcmeIdAsync();
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(this._Fixture, tenantId);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/tenant-users/{userId}")
			.WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private async Task<Guid> _GetAcmeIdAsync() {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.Tenant
			.Where(tenant => tenant.Code == SeedConstants.Tenants.AcmeCode)
			.Select(tenant => tenant.GetRequiredId())
			.FirstAsync();
	}

	private async Task<Guid> _SeedCustomerWithStaffAccountAsync() {
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture, await this._GetAcmeIdAsync()
		);
		await using var db = this._Fixture.OpenDb();
		var account = UserAccount.CreateStaffAccount(userId);
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		return userId;
	}
}
