using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Webhooks;

// The safety read finds a result the webhook should have brought: the webhook is switched on
// again without anybody, and the organisation learns why only when that is refused.
public sealed class AggregatorWebhookRepairSpec : IClassFixture<ApiFixture>, IAsyncLifetime {
	private const string _PublishedPost =
		"""{"post":{"_id":"zp-1","platforms":[{"status":"published","platformPostId":"fb-1","platformPostUrl":"https://facebook.example/fb-1"}]}}""";

	private readonly ApiFixture _Fixture;
	private readonly FakeAggregatorServer _Fake;
	private SeededAggregatedPublication _Seeded = new(Guid.Empty, Guid.Empty, Guid.Empty, Guid.Empty, string.Empty);

	public AggregatorWebhookRepairSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Fake = fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
	}

	public async Task InitializeAsync() {
		this._Reset();
		this._Seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		await this._InScopeAsync(async (registrar, db) => await registrar.RegisterAsync(
			await db.AggregatorConnection.SingleAsync(c => c.Id == this._Seeded.ConnectionId), CancellationToken.None
		));
		await this._AgeAsync();
		this._Fake.PostResponder = () => (
			HttpStatusCode.Created,
			"""{"post":{"_id":"zp-1","status":"publishing","platforms":[{"platform":"facebook","status":"processing"}]}}"""
		);
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			this._Seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload {
				PublicationId = this._Seeded.Id,
				IdempotencyKey = this._Seeded.IdempotencyKey,
			}
		);
		this._Fake.GetPostResponder = _ => (HttpStatusCode.OK, AggregatorWebhookRepairSpec._PublishedPost);
		this._Fake.Requests.Clear();
	}

	public Task DisposeAsync() {
		this._Reset();
		return Task.CompletedTask;
	}

	[Fact]
	public async Task ItShouldSwitchTheWebhookOnAgainWithoutTellingAnybody() {
		var before = await this._RowAsync();
		this._SwitchOff();

		await this._ReadAsync();

		var (id, hook) = this._Fake.Webhooks.Should().ContainSingle().Subject;
		hook.GetProperty("isActive").GetBoolean().Should().BeTrue();
		var after = await this._RowAsync();
		after.AggregatorWebhookId.Should().Be(id).And.Be(before.AggregatorWebhookId);
		after.ProtectedWebhookSecret.Should().Be(before.ProtectedWebhookSecret);
		after.ReportsResults().Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldCreateTheWebhookAgainWhenTheAggregatorLostIt() {
		this._Fake.Webhooks.Clear();

		await this._ReadAsync();

		(await this._RowAsync()).AggregatorWebhookId.Should()
			.Be(this._Fake.Webhooks.Should().ContainSingle().Subject.Key);
	}

	[Theory]
	[InlineData(HttpStatusCode.Forbidden, AggregatorWebhookFailure.NotAllowed)]
	[InlineData(HttpStatusCode.PaymentRequired, AggregatorWebhookFailure.PlanBlocked)]
	[InlineData(HttpStatusCode.BadRequest, AggregatorWebhookFailure.Refused)]
	public async Task ItShouldStoreTheCauseOfARefusalAndNotAskAgain(
		HttpStatusCode status, AggregatorWebhookFailure cause
	) {
		this._SwitchOff();
		this._Fake.WebhookStatus = status;

		await this._ReadAsync();

		var row = await this._RowAsync();
		row.ReportsResults().Should().BeFalse();
		row.WebhookFailure.Should().Be(cause);
		row.Status.Should().Be(AggregatorConnectionStatus.Active, "the key itself still works");
		await this._AgeAsync();
		await this._RepairAsync();
		this._WebhookCalls().Should().Be(1);
	}

	[Theory]
	[InlineData(HttpStatusCode.ServiceUnavailable)]
	[InlineData(HttpStatusCode.TooManyRequests)]
	public async Task ItShouldStaySilentWhenTheAggregatorIsDownAndTryAgainLater(HttpStatusCode status) {
		this._SwitchOff();
		this._Fake.WebhookStatus = status;

		await this._ReadAsync();
		await this._RepairAsync();

		(await this._RowAsync()).ReportsResults().Should().BeTrue("nothing is known about the webhook");
		this._WebhookCalls().Should().Be(1, "a second missed result in the same hour asks nothing");

		this._Fake.WebhookStatus = null;
		await this._AgeAsync();
		await this._RepairAsync();
		this._Fake.Webhooks.Single().Value.GetProperty("isActive").GetBoolean().Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldClearAnEarlierFailureToReachTheAggregator() {
		this._SwitchOff();
		await this._SetAsync(set => set.SetProperty(c => c.WebhookFailure, AggregatorWebhookFailure.Unreachable));

		await this._ReadAsync();

		(await this._RowAsync()).ReportsResults().Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldSendTheNewSecretAgainWhenTheAggregatorWasDownAsTheKeyChanged() {
		this._Fake.WebhookStatus = HttpStatusCode.ServiceUnavailable;
		await this._SaveNewKeyAsync();
		this._Fake.WebhookStatus = null;
		await this._AgeAsync();

		await this._ReadAsync();

		var row = await this._RowAsync();
		row.ReportsResults().Should().BeTrue();
		this._HeldSecret().Should().Be(this._SecretOf(row), "the webhook was still on, with the old secret");
	}

	[Fact]
	public async Task ItShouldEndWithTheNewSecretWhenTheKeyIsReplacedDuringTheRepair() {
		this._SwitchOff();
		this._BeforeSecondCall(this._SaveNewKeyAsync);

		await this._RepairAsync();

		var row = await this._RowAsync();
		row.ReportsResults().Should().BeTrue();
		this._HeldSecret().Should().Be(this._SecretOf(row));
	}

	[Fact]
	public async Task ItShouldLeaveNoWebhookBehindWhenTheKeyIsRemovedDuringTheRepair() {
		this._Fake.Webhooks.Clear();
		this._BeforeSecondCall(() => this._SetAsync(set => set.SetProperty(c => c.IsDeleted, true)));

		await this._RepairAsync();

		this._WebhookCalls().Should().Be(3, "a look-up, a creation, then its deletion");
		this._Fake.Webhooks.Should().BeEmpty();
	}

	[Theory]
	[InlineData("")]
	[InlineData("http://api.example.test")]
	public async Task ItShouldWarnTheOperatorAndKeepTheTurnWithoutAPublicHttpsAddress(string baseUrl) {
		this._SwitchOff();
		var before = (await this._RowAsync()).LastCheckedAt;
		var logger = new CapturingLogger<AggregatorWebhookRegistrar>();
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(this._Seeded.TenantId);
		var registrar = new AggregatorWebhookRegistrar(
			db,
			scope.ServiceProvider.GetRequiredService<ICredentialProtector>(),
			scope.ServiceProvider.GetServices<IAggregatorAdapter>(),
			logger
		) { PublicBaseUrl = baseUrl };

		await registrar.RepairAsync(this._Seeded.ConnectionId, CancellationToken.None);

		logger.Warnings.Should().ContainSingle().Which.Message.Should().Contain("PUBLIC_API_BASE_URL");
		this._WebhookCalls().Should().Be(0);
		var row = await this._RowAsync();
		row.LastCheckedAt.Should().Be(before);
		row.ReportsResults().Should().BeTrue("the member can do nothing about it");
	}

	[Fact]
	public async Task ItShouldLeaveAWebhookThatIsStillOnAlone() {
		await this._ReadAsync();

		this._WebhookCalls().Should().Be(1, "it is looked up, never written");
		(await this._RowAsync()).ReportsResults().Should().BeTrue();
	}

	[Theory]
	[InlineData(200, """{"post":{"_id":"zp-1","platforms":[{"status":"processing"}]}}""")]
	[InlineData(503, "{}")]
	[InlineData(402, "{}")]
	public async Task ItShouldNotSuspectTheWebhookWhenThereWasNoResultToReport(int status, string json) {
		this._SwitchOff();
		this._Fake.GetPostResponder = _ => ((HttpStatusCode)status, json);

		await this._ReadAsync();

		this._WebhookCalls().Should().Be(0);
	}

	[Fact]
	public async Task ItShouldRepairAfterAFinalFailureThatLeavesThePostToVerify() {
		this._SwitchOff();
		this._Fake.GetPostResponder = _ => (
			HttpStatusCode.OK,
			"""{"post":{"_id":"zp-1","status":"failed","platforms":[{"status":"failed","errorCategory":"platform_error"}]}}"""
		);

		await this._ReadAsync();

		this._Fake.Webhooks.Single().Value.GetProperty("isActive").GetBoolean().Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldActOnceWhenTwoWorkersMissAResultTogether() {
		this._SwitchOff();

		await Task.WhenAll(this._RepairAsync(), this._RepairAsync());

		this._WebhookCalls().Should().Be(2, "one look-up and one update");
	}

	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldDropTheAnswerWhenTheKeyChangedMeanwhile(bool removed) {
		this._SwitchOff();
		this._Fake.WebhookStatus = HttpStatusCode.Forbidden;
		this._Fake.BeforeWebhook = () => this._SetAsync(
			set => set.SetProperty(c => c.ProtectedApiKey, "another key").SetProperty(c => c.IsDeleted, removed)
		);

		await this._RepairAsync();

		(await this._RowAsync()).WebhookFailure.Should().BeNull();
	}

	[Theory]
	[InlineData("removed")]
	[InlineData("refused key")]
	[InlineData("never set up")]
	[InlineData("another organisation")]
	public async Task ItShouldAskNothingWithoutAUsableConnection(string state) {
		this._SwitchOff();
		await this._SetAsync(set => _ = state switch {
			"removed" => set.SetProperty(c => c.IsDeleted, true),
			"refused key" => set.SetProperty(c => c.Status, AggregatorConnectionStatus.Invalid),
			"never set up" => set.SetProperty(c => c.ProtectedWebhookSecret, (string?)null),
			_ => set.SetProperty(c => c.KeyHint, "same"),
		});

		await this._RepairAsync(state == "another organisation" ? Guid.NewGuid() : null);

		this._WebhookCalls().Should().Be(0);
	}

	private void _Reset() {
		this._Fake.WebhookStatus = null;
		this._Fake.BeforeWebhook = null;
		this._Fake.PostResponder = null;
		this._Fake.GetPostResponder = null;
		this._Fake.Webhooks.Clear();
	}

	private void _SwitchOff() {
		var (id, hook) = this._Fake.Webhooks.Single();
		this._Fake.Webhooks[id] = JsonSerializer.SerializeToElement(
			new { url = hook.GetProperty("url").GetString(), isActive = false }
		);
	}

	/// <summary>Runs once, between the look-up of the webhook and the call that changes it.</summary>
	private void _BeforeSecondCall(Func<Task> act) {
		this._Fake.BeforeWebhook = () => {
			this._Fake.BeforeWebhook = () => {
				this._Fake.BeforeWebhook = null;
				return act();
			};
			return Task.CompletedTask;
		};
	}

	private async Task _SaveNewKeyAsync() {
		var key = $"sk_{Guid.NewGuid():N}";
		this._Fake.ValidKeys.Add(key);
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(this._Seeded.TenantId);
		var saved = await scope.ServiceProvider.GetRequiredService<AggregatorConnectionService>()
			.SaveAsync(AggregatorKind.Zernio, key, CancellationToken.None);
		await scope.ServiceProvider.GetRequiredService<AggregatorWebhookRegistrar>().RegisterAsync(
			saved.Should().BeOfType<SaveAggregatorKeyResult.Saved>().Subject.Connection, CancellationToken.None
		);
	}

	private string? _HeldSecret() {
		return this._Fake.Webhooks.Should().ContainSingle().Subject.Value.GetProperty("secret").GetString();
	}

	private string? _SecretOf(AggregatorConnection row) {
		return this._Fixture.Factory.Services.GetRequiredService<ICredentialProtector>().Unprotect(
			row.ProtectedWebhookSecret, AggregatorWebhookReceiver.SecretPurposeFor(row.Kind)
		).Plaintext;
	}

	private int _WebhookCalls() {
		return this._Fake.Requests.Count(
			request => request.Path.EndsWith("/webhooks/settings", StringComparison.Ordinal)
		);
	}

	private Task _ReadAsync() {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			this._Seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(this._Seeded.Id, "zp-1")
		);
	}

	private Task _RepairAsync(Guid? tenantId = null) {
		return this._InScopeAsync(
			(registrar, _) => registrar.RepairAsync(this._Seeded.ConnectionId, CancellationToken.None), tenantId
		);
	}

	private async Task _InScopeAsync(
		Func<AggregatorWebhookRegistrar, AppDbContext, Task> act, Guid? tenantId = null
	) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId ?? this._Seeded.TenantId);
		await act(scope.ServiceProvider.GetRequiredService<AggregatorWebhookRegistrar>(), db);
	}

	private Task _AgeAsync() {
		var earlier = DateTime.UtcNow.AddHours(-2);
		return this._SetAsync(set => set.SetProperty(c => c.LastCheckedAt, earlier));
	}

	private async Task _SetAsync(
		Action<Microsoft.EntityFrameworkCore.Query.UpdateSettersBuilder<AggregatorConnection>> set
	) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await db.AggregatorConnection.Where(c => c.Id == this._Seeded.ConnectionId).ExecuteUpdateAsync(set);
	}

	private async Task<AggregatorConnection> _RowAsync() {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.AggregatorConnection.AsNoTracking().SingleAsync(c => c.Id == this._Seeded.ConnectionId);
	}
}
