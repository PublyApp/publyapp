using System.Net;

using FluentAssertions;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.RateLimiting;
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

	public AggregatorSetupRateLimitSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldLetTheOwnerSetUpWithTwoMistypedKeysAndThreeResyncs() {
		// The shared test host raises this budget; here the production default applies, on
		// fresh counters, so the spec fails if the default falls back to a smaller value.
		await using var factory = this._Fixture.Factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
			var production = ApiRateLimitSettings.FromEnvironment(AppEnvironment.Instance);
			services.RemoveAll<ApiRateLimitSettings>();
			services.AddSingleton(production with {
				AggregatorSetup = new RateLimitWindowSettings(
					AppEnvironment.DefaultAggregatorSetupPermitLimit,
					AppEnvironment.DefaultAggregatorSetupWindowSeconds
				),
			});
			services.RemoveAll<IRateLimitCounterStore>();
			services.AddSingleton<IRateLimitCounterStore>(new MemoryRateLimitCounterAdapter());
		}));
		using var http = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
		var auth = new TestAuthClient(http);
		var (_, tenantId) = await auth.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
		var token = await auth.LoginAsync(TestConstants.AcmeAdminEmail, TestConstants.SeedPassword);
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		var fake = factory.Services.GetRequiredService<FakeAggregatorServer>();
		fake.ValidKeys.Add(key);
		fake.Accounts.Add(new FakeAggregatorAccount("z-limit-fb", "facebook", "limit-page"));

		var statuses = new List<HttpStatusCode> {
			await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Delete, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token),
			await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = "sk_typo_1" }),
			await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = "sk_typo_2" }),
			await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Put, AggregatorSetupRateLimitSpec._KeyUrl, tenantId, token, new { apiKey = key }),
			await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Post, $"{AggregatorSetupRateLimitSpec._KeyUrl}/check", tenantId, token),
		};
		for (var resync = 0; resync < 3; resync++) {
			statuses.Add(await AggregatorSetupRateLimitSpec._StatusAsync(http, HttpMethod.Get, "/aggregators/zernio/accounts", tenantId, token));
		}

		statuses.Add(await AggregatorSetupRateLimitSpec._StatusAsync(http,
			HttpMethod.Post, "/aggregators/zernio/import", tenantId, token,
			new { aggregatorAccountIds = AggregatorSetupRateLimitSpec._Ids }
		));

		statuses.Should().NotContain(HttpStatusCode.TooManyRequests);
		statuses[3].Should().Be(HttpStatusCode.OK);
	}

	private static async Task<HttpStatusCode> _StatusAsync(
		HttpClient http, HttpMethod method, string url, Guid tenantId, string token, object? payload = null
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token).WithTenantId(tenantId);
		if (payload is not null) {
			request.Content = JsonContent.Create(payload);
		}

		using var response = await http.SendAsync(request);
		return response.StatusCode;
	}
}
