using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Audit;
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
	private readonly string _OtherKey = $"sk_{Guid.NewGuid():N}";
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
		this._Fake.ValidKeys.Add(this._OtherKey);
	}

	public Task DisposeAsync() {
		this._Fake.WebhookStatus = null;
		this._Fake.BeforeWebhook = null;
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

	[Fact]
	public async Task ItShouldSignWithANewSecretWhenTheKeyChanges() {
		await this._SaveAsync();
		var (id, first) = this._Fake.Webhooks.Single();

		await this._SaveAsync(this._OtherKey);

		var (again, second) = this._Fake.Webhooks.Should().ContainSingle().Subject;
		again.Should().Be(id);
		second.GetProperty("secret").GetString().Should().NotBe(first.GetProperty("secret").GetString());
	}

	[Fact]
	public async Task ItShouldKeepTheNewKeyAndSayWhyWhenTheWebhookCannotFollowIt() {
		await this._SaveAsync();
		var old = this._Fake.Webhooks.Single().Value.GetProperty("secret").GetString();
		var storedBefore = (await this._RowAsync()).ProtectedWebhookSecret;
		this._Fake.WebhookStatus = HttpStatusCode.Forbidden;

		var answer = await this._SaveAsync(this._OtherKey);

		answer.GetProperty("status").GetString().Should().Be("active");
		answer.GetProperty("keyHint").GetString().Should().Be(this._OtherKey[^4..]);
		answer.GetProperty("reportsResults").GetBoolean().Should().BeFalse("the old secret is no longer accepted");
		answer.GetProperty("webhookFailure").GetString().Should().Be("not_allowed");
		(await this._RowAsync()).ProtectedWebhookSecret.Should().NotBe(storedBefore);

		this._Fake.WebhookStatus = null;
		(await this._CheckAsync()).GetProperty("reportsResults").GetBoolean().Should().BeTrue();
		this._Fake.Webhooks.Should().ContainSingle()
			.Which.Value.GetProperty("secret").GetString().Should().NotBe(old);
	}

	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldFinishAndAuditWhenTheMemberLeavesWhileTheAggregatorIsSlow(bool save) {
		await this._SaveAsync();
		var connectionId = (await this._RowAsync()).GetRequiredId();
		var action = save
			? AggregatorAuditActions.Aggregator.Connection.Saved
			: AggregatorAuditActions.Aggregator.Connection.Removed;
		var before = await this._AuditsAsync(action);
		using var member = new CancellationTokenSource();
		var aggregator = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
		this._Fake.BeforeWebhook = () => {
			member.CancelAfter(TimeSpan.Zero);
			return aggregator.Task;
		};

		var call = () => this._SendAsync(
			save ? HttpMethod.Put : HttpMethod.Delete,
			save ? new { apiKey = this._OtherKey } : null,
			cancellationToken: member.Token
		);
		using var slow = member.Token.Register(() => aggregator.TrySetResult());
		await call.Should().ThrowAsync<OperationCanceledException>();

		for (var i = 0; i < 100 && await this._AuditsAsync(action) == before; i++) {
			await Task.Delay(50);
		}

		(await this._AuditsAsync(action)).Should().Be(before + 1);
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await db.AggregatorConnection.AsNoTracking().SingleAsync(c => c.Id == connectionId))
			.IsDeleted.Should().Be(!save);
	}

	[Fact]
	public async Task ItShouldReuseTheWebhookOfItsAddressWhenTheAnswerOfItsCreationWasLost() {
		await this._SaveAsync();
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await db.AggregatorConnection.Where(c => c.TenantId == this._TenantId && !c.IsDeleted)
				.ExecuteUpdateAsync(set => set.SetProperty(c => c.AggregatorWebhookId, (string?)null));
		}

		await this._CheckAsync();

		(await this._RowAsync()).AggregatorWebhookId.Should().Be(this._Fake.Webhooks.Should().ContainSingle().Subject.Key);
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
		new AggregatorWebhookCall("sk_secret", "https://x", "s3cret").ToString()
			.Should().NotContain("sk_secret").And.NotContain("s3cret");
	}

	private Task<JsonElement> _SaveAsync(string? key = null) {
		return this._SendAsync(HttpMethod.Put, new { apiKey = key ?? this._Key });
	}

	private async Task<int> _AuditsAsync(string action) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.AuditLog.CountAsync(log => log.Action == action);
	}

	private Task<JsonElement> _CheckAsync() {
		return this._SendAsync(HttpMethod.Post, null, "/check");
	}

	private async Task<JsonElement> _SendAsync(
		HttpMethod method,
		object? payload = null,
		string suffix = "",
		CancellationToken cancellationToken = default
	) {
		using var request = new HttpRequestMessage(method, AggregatorWebhookRegistrarSpec._Url + suffix)
			.WithSessionToken(this._Token).WithTenantId(this._TenantId);
		request.Content = payload is null ? null : JsonContent.Create(payload);
		using var response = await this._Fixture.HttpClient.SendAsync(request, cancellationToken);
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
