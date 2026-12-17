using System.Net;

using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

// #2343: the default budget must let an owner set Zernio up with typing mistakes and several
// re-syncs; it must never be the hourly social-connect one (5 per session).
public sealed class AggregatorSetupRateLimitSpec : IClassFixture<ApiFixture> {
	private const string _KeyUrl = "/aggregators/zernio/connection";
	private static readonly string[] _Ids = ["z-limit-fb"];
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;

	public AggregatorSetupRateLimitSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
	}

	[Fact]
	public async Task ItShouldLetTheOwnerSetUpWithTwoMistypedKeysAndThreeResyncs() {
		var auth = new TestAuthClient(this._Http);
		var (_, tenantId) = await auth.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
		var token = await auth.LoginAsync(TestConstants.AcmeAdminEmail, TestConstants.SeedPassword);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var fake = this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
		fake.ValidKeys.Add(key);
		fake.Accounts.Add(new FakeAggregatorAccount("z-limit-fb", "facebook", "limit-page"));

		var statuses = new List<HttpStatusCode> {
			await this._StatusAsync(HttpMethod.Delete, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token),
			await this._StatusAsync(HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = "sk_typo_1" }),
			await this._StatusAsync(HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = "sk_typo_2" }),
			await this._StatusAsync(HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = key }),
			await this._StatusAsync(HttpMethod.Post, $"{AggregatorSetupRateLimitSpec._KeyUrl}/check", tenantId, token),
		};
		for (var resync = 0; resync < 3; resync++) {
			statuses.Add(await this._StatusAsync(HttpMethod.Get, "/aggregators/zernio/accounts", tenantId, token));
		}

		statuses.Add(await this._StatusAsync(
			HttpMethod.Post, "/aggregators/zernio/import", tenantId, token,
			new { aggregatorAccountIds = AggregatorSetupRateLimitSpec._Ids }
		));

		statuses.Should().NotContain(HttpStatusCode.TooManyRequests);
		statuses[3].Should().Be(HttpStatusCode.OK);
	}

	private async Task<HttpStatusCode> _StatusAsync(
		HttpMethod method, string url, Guid tenantId, string token, object? payload = null
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token).WithTenantId(tenantId);
		if (payload is not null) {
			request.Content = JsonContent.Create(payload);
		}

		using var response = await this._Http.SendAsync(request);
		return response.StatusCode;
	}
}
