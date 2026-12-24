using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Webhooks;

// The webhook follows the key: created when it is saved, repaired when it is checked, deleted
// when it is removed, and never in the way of the key itself.
public sealed class AggregatorWebhookRegistrarSpec : IClassFixture<ApiFixture>, IAsyncLifetime {
	private const string _Url = "/aggregators/zernio/connection";

	private readonly ApiFixture _Fixture;
	private readonly TestAuthClient _AuthClient;
	private readonly FakeAggregatorServer _Fake;
	private readonly string _Key = $"sk_{Guid.NewGuid():N}";
	private Guid _TenantId;
	private string _Token = string.Empty;

	public AggregatorWebhookRegistrarSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._AuthClient = new TestAuthClient(fixture.HttpClient);
		this._Fake = fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
	}

	public async Task InitializeAsync() {
		(_, this._TenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
		this._Token = await this._AuthClient.LoginAsync(TestConstants.AcmeAdminEmail, TestConstants.SeedPassword);
		this._Fake.WebhookStatus = null;
		await this._SendAsync(HttpMethod.Delete);
		this._Fake.Webhooks.Clear();
		this._Fake.ValidKeys.Add(this._Key);
	}

	public Task DisposeAsync() {
		this._Fake.WebhookStatus = null;
		return Task.CompletedTask;
	}

	[Fact]
	public async Task ItShouldRegisterItsOwnAddressAndAnEncryptedSecretWhenTheKeyIsSaved() {
		var answer = await this._SaveAsync();

		var row = await this._RowAsync();
		var (id, asked) = this._Fake.Webhooks.Should().ContainSingle().Subject;
		row.AggregatorWebhookId.Should().Be(id);
		asked.GetProperty("url").GetString().Should()
			.Be($"https://api.example.test/webhooks/aggregators/zernio/{row.Id}");
		asked.GetProperty("events").EnumerateArray().Select(e => e.GetString()).Should()
			.Equal("post.platform.published", "post.platform.failed", "post.cancelled");
		var secret = asked.GetProperty("secret").GetString();
		secret.Should().HaveLength(64);
		row.ProtectedWebhookSecret.Should().NotBeNullOrEmpty().And.NotContain(secret);
		answer.GetRawText().Should().NotContain(secret).And.NotContain(this._Key);
		answer.GetProperty("reportsResults").GetBoolean().Should().BeTrue();
		answer.GetProperty("webhookFailure").ValueKind.Should().Be(JsonValueKind.Null);
	}

	[Fact]
	public async Task ItShouldKeepOneWebhookAndItsSecretWhenTheKeyIsSavedAgain() {
		await this._SaveAsync();
		var (id, first) = this._Fake.Webhooks.Single();

		await this._SaveAsync();

		var (again, second) = this._Fake.Webhooks.Should().ContainSingle().Subject;
		again.Should().Be(id);
		second.GetProperty("secret").GetString().Should().Be(first.GetProperty("secret").GetString());
	}

	[Theory]
	[InlineData(HttpStatusCode.Forbidden, "not_allowed")]
	[InlineData(HttpStatusCode.PaymentRequired, "plan_blocked")]
	[InlineData(HttpStatusCode.BadRequest, "refused")]
	[InlineData(HttpStatusCode.Unauthorized, "key_refused")]
	[InlineData(HttpStatusCode.TooManyRequests, "unreachable")]
	[InlineData(HttpStatusCode.ServiceUnavailable, "unreachable")]
	public async Task ItShouldSaveTheKeyAndSayWhyWhenTheAggregatorRefusesTheWebhook(HttpStatusCode status, string cause) {
		this._Fake.WebhookStatus = status;

		var answer = await this._SaveAsync();

		answer.GetProperty("status").GetString().Should().Be("active", "the key itself works");
		answer.GetProperty("reportsResults").GetBoolean().Should().BeFalse();
		answer.GetProperty("webhookFailure").GetString().Should().Be(cause);
	}

	[Fact]
	public async Task ItShouldRepairARefusedOrDeletedWebhookWhenTheKeyIsChecked() {
		this._Fake.WebhookStatus = HttpStatusCode.Forbidden;
		await this._SaveAsync();
		this._Fake.WebhookStatus = null;

		(await this._CheckAsync()).GetProperty("reportsResults").GetBoolean().Should().BeTrue();
		this._Fake.Webhooks.Clear();
		(await this._CheckAsync()).GetProperty("reportsResults").GetBoolean().Should().BeTrue();

		(await this._RowAsync()).AggregatorWebhookId.Should().Be(this._Fake.Webhooks.Single().Key);
	}

	[Fact]
	public async Task ItShouldDeleteTheWebhookAndEraseTheSecretWhenTheKeyIsRemoved() {
		await this._SaveAsync();

		var answer = await this._SendAsync(HttpMethod.Delete);

		answer.GetProperty("key").GetString().Should().Be("aggregator-connection-removed-success");
		this._Fake.Webhooks.Should().BeEmpty();
		(await this._RowAsync(isDeleted: true)).ProtectedWebhookSecret.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldRemoveTheKeyAndSayTheWebhookStaysWhenTheAggregatorRefusesToDeleteIt() {
		await this._SaveAsync();
		this._Fake.WebhookStatus = HttpStatusCode.Forbidden;

		var answer = await this._SendAsync(HttpMethod.Delete);

		answer.GetProperty("key").GetString().Should().Be("aggregator-connection-removed-webhook-kept");
		(await this._RowAsync(isDeleted: true)).ProtectedApiKey.Should().BeEmpty();
	}

	[Theory]
	[InlineData("")]
	[InlineData("http://localhost:5000")]
	[InlineData("not a url")]
	public void ItShouldHaveNoAddressToOfferWithoutAPublicHttpsUrl(string baseUrl) {
		AggregatorWebhookRegistrar.UrlFor(baseUrl, AggregatorKind.Zernio, Guid.NewGuid()).Should().BeNull();
	}

	[Fact]
	public void ItShouldNeverPrintTheKeyOrTheSecretOfARegistration() {
		new AggregatorWebhookCall("sk_secret", "wh", "https://x", "s3cret").ToString()
			.Should().NotContain("sk_secret").And.NotContain("s3cret");
	}

	private Task<JsonElement> _SaveAsync() {
		return this._SendAsync(HttpMethod.Put, new { apiKey = this._Key });
	}

	private Task<JsonElement> _CheckAsync() {
		return this._SendAsync(HttpMethod.Post, null, "/check");
	}

	private async Task<JsonElement> _SendAsync(HttpMethod method, object? payload = null, string suffix = "") {
		using var request = new HttpRequestMessage(method, AggregatorWebhookRegistrarSpec._Url + suffix)
			.WithSessionToken(this._Token).WithTenantId(this._TenantId);
		request.Content = payload is null ? null : JsonContent.Create(payload);
		using var response = await this._Fixture.HttpClient.SendAsync(request);
		return await response.Content.ReadFromJsonAsync<JsonElement>();
	}

	private async Task<AggregatorConnection> _RowAsync(bool isDeleted = false) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.AggregatorConnection.AsNoTracking()
			.Where(c => c.TenantId == this._TenantId && c.IsDeleted == isDeleted)
			.OrderByDescending(c => c.CreatedAt)
			.FirstAsync();
	}
}
