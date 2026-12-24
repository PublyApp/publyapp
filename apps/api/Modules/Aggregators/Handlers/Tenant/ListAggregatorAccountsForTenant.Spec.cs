using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

// Slice 2 of #2343: the « Importer depuis Zernio » listing against the in-process fake.
// Only the platforms in EnabledAggregatedPlatforms (Facebook, text posts) are importable;
// the listing carries the facts the drawer needs.
public sealed class ListAggregatorAccountsForTenantSpec : IClassFixture<ApiFixture> {
	private const string _KeyUrl = "/aggregators/zernio/connection";
	private const string _AccountsUrl = "/aggregators/zernio/accounts";

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public ListAggregatorAccountsForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldListEveryAccountAndMarkOnlyFacebookSupported() {
		var (tenantId, token) = await this._LoginAsync(
			SeedConstants.Tenants.AcmeName, TestConstants.AcmeAdminEmail
		);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var fake = this._Fake();
		fake.ValidKeys.Add(key);
		fake.Accounts.AddRange([
			new FakeAggregatorAccount("z-fb-1", "facebook", "acme-page"),
			new FakeAggregatorAccount("z-ig-1", "instagram", "acme-instagram", "https://cdn.example/a.png"),
			new FakeAggregatorAccount("z-x-1", "twitter", "acme-x"),
			new FakeAggregatorAccount("z-fb-broken", "facebook", "acme-broken", Health: AggregatorAccountHealth.NeedsReconnection),
		]);
		await this._SaveKeyAsync(tenantId, token, key);
		await this._SeedImportedAccountAsync(tenantId, "z-fb-1");

		using var response = await this._SendAsync(HttpMethod.Get, ListAggregatorAccountsForTenantSpec._AccountsUrl, tenantId, token);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await response.Content.ReadAsStringAsync();
		body.Should().NotContain(key);
		using var document = JsonDocument.Parse(body);
		var accounts = document.RootElement.GetProperty("accounts");
		accounts.GetArrayLength().Should().Be(4);
		accounts.EnumerateArray().Where(account => account.GetProperty("supported").GetBoolean())
			.Select(account => account.GetProperty("provider").GetString())
			.Should().Equal("facebook", "facebook");
		accounts.EnumerateArray().Select(account => account.GetProperty("health").GetString())
			.Should().Equal("usable", "usable", "usable", "needs_reconnection");
		var facebook = accounts.EnumerateArray()
			.Single(account => account.GetProperty("aggregatorAccountId").GetString() == "z-fb-1");
		facebook.GetProperty("handle").GetString().Should().Be("acme-page");
		facebook.GetProperty("alreadyImported").GetBoolean().Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldAnswer404WithoutAKeyAndNeverUseAnotherTenantsKey() {
		var (tenantA, tokenA) = await this._LoginAsync(
			SeedConstants.Tenants.AcmeName, TestConstants.AcmeAdminEmail
		);
		var (tenantB, tokenB) = await this._LoginAsync(
			SeedConstants.Tenants.TechStartName, TestConstants.TechStartAdminEmail
		);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		this._Fake().ValidKeys.Add(key);
		await this._SaveKeyAsync(tenantA, tokenA, key);

		using var other = await this._SendAsync(HttpMethod.Get, ListAggregatorAccountsForTenantSpec._AccountsUrl, tenantB, tokenB);

		other.StatusCode.Should().Be(HttpStatusCode.NotFound);
		using var unknown = await this._SendAsync(
			HttpMethod.Get, "/aggregators/nope/accounts", tenantA, tokenA
		);
		unknown.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task ItShouldRefuseARevokedKeyAndAnUnreachableAggregator() {
		var (tenantId, token) = await this._LoginAsync(
			SeedConstants.Tenants.AcmeName, TestConstants.AcmeAdminEmail
		);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var fake = this._Fake();
		fake.ValidKeys.Add(key);
		await this._SaveKeyAsync(tenantId, token, key);

		fake.ValidKeys.Clear();
		using var revoked = await this._SendAsync(HttpMethod.Get, ListAggregatorAccountsForTenantSpec._AccountsUrl, tenantId, token);
		revoked.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		(await revoked.Content.ReadAsStringAsync())
			.Should().Contain("Zernio refused this key").And.NotContain(key);

		fake.ValidKeys.Add(key);
		fake.ForcedStatus = HttpStatusCode.ServiceUnavailable;
		try {
			using var down = await this._SendAsync(HttpMethod.Get, ListAggregatorAccountsForTenantSpec._AccountsUrl, tenantId, token);
			down.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
		} finally {
			fake.ForcedStatus = null;
		}
	}


	[Fact]
	public async Task ItShouldForbidMembersWithoutTheViewPermission() {
		var (tenantId, _) = await this._LoginAsync(
			SeedConstants.Tenants.AcmeName, TestConstants.AcmeAdminEmail
		);
		var email = await this._CreateBareMemberAsync(tenantId);
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._SendAsync(HttpMethod.Get, ListAggregatorAccountsForTenantSpec._AccountsUrl, tenantId, token);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	private async Task _SeedImportedAccountAsync(Guid tenantId, string aggregatorAccountId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.SocialAccount.Add(new SocialAccount {
			TenantId = tenantId,
			Provider = SocialProvider.Facebook,
			DeliveryRoute = DeliveryRoute.Aggregator,
			AggregatorKind = Modules.Aggregators.Ports.AggregatorKind.Zernio,
			AggregatorAccountId = aggregatorAccountId,
			ExternalAccountId = aggregatorAccountId,
			DisplayHandle = "acme-page",
			CredentialType = SocialCredentialType.Aggregated,
			ProtectedCredentials = string.Empty,
		});
		await db.SaveChangesAsync();
	}

	private async Task _SaveKeyAsync(Guid tenantId, string token, string key) {
		using var response = await this._SendAsync(
			HttpMethod.Put, ListAggregatorAccountsForTenantSpec._KeyUrl, tenantId, token, new { apiKey = key }
		);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private FakeAggregatorServer _Fake() {
		return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
	}

	private async Task<HttpResponseMessage> _SendAsync(
		HttpMethod method, string url, Guid tenantId, string token, object? payload = null
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token).WithTenantId(tenantId);
		if (payload is not null) {
			request.Content = JsonContent.Create(payload);
		}

		return await this._Http.SendAsync(request);
	}

	private async Task<(Guid TenantId, string Token)> _LoginAsync(string tenantName, string email) {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(tenantName);
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		// The fixture's database is shared: start from a keyless tenant.
		using var _ = await this._SendAsync(HttpMethod.Delete, ListAggregatorAccountsForTenantSpec._KeyUrl, tenantId, token);
		return (tenantId, token);
	}

	private async Task<string> _CreateBareMemberAsync(Guid tenantId) {
		var email = $"agg-list-{Guid.NewGuid():N}@example.com";
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			IsVerified = true,
			Status = UserStatus.Active,
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		db.UserAccount.Add(account);
		await db.SaveChangesAsync();
		return email;
	}
}
