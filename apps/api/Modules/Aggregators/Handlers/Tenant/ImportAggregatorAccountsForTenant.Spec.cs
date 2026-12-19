using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Audit;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

// #2343 import slice: the chosen aggregator accounts become social accounts, against the
// in-process fake only. Each case uses its own aggregator account ids on the shared database.
public sealed class ImportAggregatorAccountsForTenantSpec : IClassFixture<ApiFixture> {
	private const string _KeyUrl = "/aggregators/zernio/connection";
	private const string _ImportUrl = "/aggregators/zernio/import";

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public ImportAggregatorAccountsForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldImportAFacebookPageIdempotentlyWithoutLeakingTheKey() {
		var (tenantId, token, key) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "acme-page");

		using var first = await this._ImportAsync(tenantId, token, id);
		var body = await first.Content.ReadAsStringAsync();
		first.StatusCode.Should().Be(HttpStatusCode.OK, body);
		body.Should().NotContain(key);
		var account = JsonElement.Parse(body).GetProperty("accounts")[0];
		account.GetProperty("provider").GetString().Should().Be("facebook");
		account.GetProperty("deliveryRoute").GetString().Should().Be("aggregator");
		account.GetProperty("aggregatorKind").GetString().Should().Be("zernio");
		account.GetProperty("credentialType").GetString().Should().Be("aggregated");
		account.GetProperty("status").GetString().Should().Be("active");

		this._Fake().Accounts.RemoveAll(a => a.Id == id);
		this._Fake().Accounts.Add(new FakeAggregatorAccount(id, "facebook", "acme-page-renamed"));
		using var again = await this._ImportAsync(tenantId, token, id);

		again.StatusCode.Should().Be(HttpStatusCode.OK);
		var rows = await this._RowsAsync(tenantId, id);
		rows.Should().ContainSingle().Which.DisplayHandle.Should().Be("acme-page-renamed");
		rows[0].GetRequiredId().Should().Be(account.GetProperty("id").GetGuid());
		(await this._AuditCountAsync(rows[0].GetRequiredId())).Should().Be(2);
	}

	[Fact]
	public async Task ItShouldReviveARemovedAccountOnReimport() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "revived-page");
		using var _ = await this._ImportAsync(tenantId, token, id);
		await this._SetStatusAsync(tenantId, id, SocialAccountStatus.Revoked);

		using var again = await this._ImportAsync(tenantId, token, id);

		again.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._RowsAsync(tenantId, id)).Should().ContainSingle()
			.Which.Status.Should().Be(SocialAccountStatus.Active);
	}

	[Fact]
	public async Task ItShouldStoreABrokenAggregatorAccountAsNeedingReconnectionAndRepairItOnResync() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = $"z-facebook-{Guid.NewGuid():N}";
		var fake = this._Fake();
		fake.Accounts.Add(new FakeAggregatorAccount(id, "facebook", "broken-page", Health: AggregatorAccountHealth.NeedsReconnection));

		using var first = await this._ImportAsync(tenantId, token, id);

		first.StatusCode.Should().Be(HttpStatusCode.OK);
		var item = JsonElement.Parse(await first.Content.ReadAsStringAsync()).GetProperty("accounts")[0];
		item.GetProperty("status").GetString().Should().Be("needs_reconnect");
		item.GetProperty("failureReason").GetString().Should().Be("aggregator_needs_reconnection");
		item.GetProperty("lastError").ValueKind.Should().Be(JsonValueKind.Null, "no English sentence is stored");
		var stored = (await this._RowsAsync(tenantId, id)).Should().ContainSingle().Subject;
		stored.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		stored.LastSuccessAt.Should().BeNull("a broken account never counts as a success");

		fake.Accounts.RemoveAll(a => a.Id == id);
		fake.Accounts.Add(new FakeAggregatorAccount(id, "facebook", "broken-page"));
		using var repaired = await this._ImportAsync(tenantId, token, id);

		repaired.StatusCode.Should().Be(HttpStatusCode.OK);
		var healed = (await this._RowsAsync(tenantId, id)).Should().ContainSingle().Subject;
		healed.Status.Should().Be(SocialAccountStatus.Active);
		healed.LastError.Should().BeNull();
		healed.FailureReason.Should().BeNull("a repaired account carries no old reason");
	}

	[Fact]
	public async Task ItShouldStoreAPageThatCannotPostWithItsOwnReason() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = $"z-facebook-{Guid.NewGuid():N}";
		this._Fake().Accounts.Add(new FakeAggregatorAccount(id, "facebook", "side-effect", Health: AggregatorAccountHealth.CannotPost));

		using var response = await this._ImportAsync(tenantId, token, id);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var stored = (await this._RowsAsync(tenantId, id)).Should().ContainSingle().Subject;
		stored.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		stored.FailureReason.Should().Be(SocialAccountFailureReason.AggregatorCannotPost);
	}

	[Fact]
	public async Task ItShouldBringADisconnectedPageBackAsNeedingReconnectionWhenItIsStillBroken() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "gone-and-broken");
		using var _ = await this._ImportAsync(tenantId, token, id);
		await this._SetStatusAsync(tenantId, id, SocialAccountStatus.Revoked);
		var fake = this._Fake();
		fake.Accounts.RemoveAll(a => a.Id == id);
		fake.Accounts.Add(new FakeAggregatorAccount(id, "facebook", "gone-and-broken", Health: AggregatorAccountHealth.NeedsReconnection));

		using var again = await this._ImportAsync(tenantId, token, id);

		again.StatusCode.Should().Be(HttpStatusCode.OK);
		var stored = (await this._RowsAsync(tenantId, id)).Should().ContainSingle().Subject;
		stored.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		stored.FailureReason.Should().Be(SocialAccountFailureReason.AggregatorNeedsReconnection);
	}

	[Fact]
	public async Task ItShouldKeepTheReasonWhenTheProjectsOfABrokenPageChange() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = $"z-facebook-{Guid.NewGuid():N}";
		this._Fake().Accounts.Add(new FakeAggregatorAccount(id, "facebook", "broken-projects", Health: AggregatorAccountHealth.NeedsReconnection));
		using var imported = await this._ImportAsync(tenantId, token, id);
		var accountId = JsonElement.Parse(await imported.Content.ReadAsStringAsync()).GetProperty("accounts")[0].GetProperty("id").GetGuid();

		using var response = await this._SendAsync(
			HttpMethod.Put, $"/social-accounts/{accountId}/projects", tenantId, token, new { projectIds = Array.Empty<Guid>() }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = JsonElement.Parse(await response.Content.ReadAsStringAsync());
		body.GetProperty("status").GetString().Should().Be("needs_reconnect");
		body.GetProperty("failureReason").GetString().Should().Be("aggregator_needs_reconnection");
	}

	[Fact]
	public async Task ItShouldFlagAnActiveAccountThatTheAggregatorNowReportsBroken() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "later-broken");
		using var _ = await this._ImportAsync(tenantId, token, id);
		var fake = this._Fake();
		fake.Accounts.RemoveAll(a => a.Id == id);
		fake.Accounts.Add(new FakeAggregatorAccount(id, "facebook", "later-broken", Health: AggregatorAccountHealth.NeedsReconnection));

		using var again = await this._ImportAsync(tenantId, token, id);

		again.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._RowsAsync(tenantId, id)).Should().ContainSingle()
			.Which.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
	}

	[Fact]
	public async Task ItShouldRefuseAnUnlistedAndAnUnsupportedAccountAndStoreNothing() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var facebook = this._ListOnFake("facebook", "ok-page");
		var instagram = this._ListOnFake("instagram", "ig");

		using var response = await this._ImportAsync(tenantId, token, facebook, instagram, "not-listed");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var text = await response.Content.ReadAsStringAsync();
		text.Should().Contain("aggregator-account-not-importable")
			.And.Contain(instagram).And.Contain("not-listed");
		(await this._RowsAsync(tenantId, facebook)).Should().BeEmpty("nothing is imported when one id is refused");
	}

	[Fact]
	public async Task ItShouldAnswer409WhenThePageIsAlreadyConnectedDirectly() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "native-page");
		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			db.SocialAccount.Add(new SocialAccount {
				TenantId = tenantId,
				Provider = SocialProvider.Facebook,
				ExternalAccountId = id,
				DisplayHandle = "native-page",
				CredentialType = SocialCredentialType.OAuth,
				ProtectedCredentials = "protected",
			});
			await db.SaveChangesAsync();
		}

		using var response = await this._ImportAsync(tenantId, token, id);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		(await response.Content.ReadAsStringAsync()).Should().Contain("aggregator-account-already-connected");
		(await this._RowsAsync(tenantId, id)).Should().ContainSingle()
			.Which.DeliveryRoute.Should().Be(DeliveryRoute.Native);
	}

	[Fact]
	public async Task ItShouldAnswer404WithoutAKeyAndForbidAMemberWithoutManage() {
		var (tenantId, token) = await this._LoginAsync();
		var id = this._ListOnFake("facebook", "nokey");

		using var noKey = await this._ImportAsync(tenantId, token, id);
		noKey.StatusCode.Should().Be(HttpStatusCode.NotFound);

		var member = await this._AuthClient.LoginAsync(
			await this._CreateViewOnlyMemberAsync(tenantId), TestConstants.SeedPassword
		);
		using var forbidden = await this._ImportAsync(tenantId, member, id);
		forbidden.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseAPlatformTheOperatorSwitchedOff() {
		var (tenantId, token, key) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "off-page");
		var factory = this._Fixture.Factory.WithWebHostBuilder(builder => builder.ConfigureServices(
			services => services.AddSingleton<IProviderAvailability>(new FacebookOff())
		));
		// The derived host has its own fake aggregator: give it the same key and account.
		var fake = factory.Services.GetRequiredService<FakeAggregatorServer>();
		fake.ValidKeys.Add(key);
		fake.Accounts.Add(new FakeAggregatorAccount(id, "facebook", "off-page"));
		var http = factory.CreateClient();
		using var request = new HttpRequestMessage(HttpMethod.Post, ImportAggregatorAccountsForTenantSpec._ImportUrl)
			.WithSessionToken(token).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { aggregatorAccountIds = new[] { id } });

		using var response = await http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		(await this._RowsAsync(tenantId, id)).Should().BeEmpty();
	}

	// Import, then the composer offers the page, then a publish goes through the organisation's
	// own key to the fake aggregator and the publication ends Published.
	[Fact]
	public async Task ItShouldPublishATextPostToAnImportedPageThroughTheAggregator() {
		var (tenantId, token, key) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "e2e-page");
		using var imported = await this._ImportAsync(tenantId, token, id);
		var accountId = JsonElement.Parse(await imported.Content.ReadAsStringAsync()).GetProperty("accounts")[0].GetProperty("id").GetGuid();
		using var targets = await this._SendAsync(HttpMethod.Get, "/publishing/publish-targets", tenantId, token);
		(await targets.Content.ReadAsStringAsync()).Should().Contain(accountId.ToString());
		var text = $"hello from the import spec {Guid.NewGuid():N}";
		var postId = await this._SeedPostAsync(tenantId, text);

		using var publish = await this._SendAsync(
			HttpMethod.Post, $"/posts/{postId}/publish-now", tenantId, token, new { accountIds = new[] { accountId } }
		);
		publish.StatusCode.Should().Be(HttpStatusCode.OK);
		var outcome = await this._RunQueuedPublishJobAsync(tenantId, postId);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var sent = this._Fake().Posts.Single(post => post.Body.Contains(text));
		sent.Body.Should().Contain(id).And.NotContain(key);
		this._Fake().Requests.Should().Contain(request => request.Key == key);
		var publication = await this._PublicationAsync(tenantId, postId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.DeliveryRoute.Should().Be(DeliveryRoute.Aggregator);
		publication.ExternalUrl.Should().StartWith("https://facebook.example/");
	}

	// A disconnected aggregated page has no secret to erase, so the session itself must refuse it:
	// a post queued before the disconnect, one waiting to retry, and a publish-now after it.
	[Fact]
	public async Task ItShouldNeverPostToAPageDisconnectedAfterItsPublishNowWasQueued() {
		var page = await this._ImportedPageAsync("queued-page");
		var postId = await this._SeedPostAsync(page.TenantId, page.Text);
		await this._PublishNowAsync(page, postId);
		await this._DisconnectAsync(page);

		var outcome = await this._RunQueuedPublishJobAsync(page.TenantId, postId);

		await this._AssertDisconnectedNotPostedAsync(page, postId, outcome);
	}

	[Fact]
	public async Task ItShouldNeverPostToAPageDisconnectedWhileItsPostWaitedToRetry() {
		var page = await this._ImportedPageAsync("retry-page");
		var postId = await this._SeedPostAsync(page.TenantId, page.Text);
		await this._PublishNowAsync(page, postId);
		await this._MarkInProgressAsync(page.TenantId, postId);
		await this._DisconnectAsync(page);

		var outcome = await this._RunQueuedPublishJobAsync(page.TenantId, postId, attempts: 1);

		await this._AssertDisconnectedNotPostedAsync(page, postId, outcome);
	}

	[Fact]
	public async Task ItShouldNeverPostWhenPublishNowNamesAPageDisconnectedBefore() {
		var page = await this._ImportedPageAsync("gone-page");
		var postId = await this._SeedPostAsync(page.TenantId, page.Text);
		await this._DisconnectAsync(page);
		await this._PublishNowAsync(page, postId);

		var outcome = await this._RunQueuedPublishJobAsync(page.TenantId, postId);

		await this._AssertDisconnectedNotPostedAsync(page, postId, outcome);
	}

	[Fact]
	public async Task ItShouldNotListADisconnectedPageAsAlreadyImported() {
		var page = await this._ImportedPageAsync("flag-page");
		await this._DisconnectAsync(page);

		using var listing = await this._SendAsync(
			HttpMethod.Get, "/aggregators/zernio/accounts", page.TenantId, page.Token
		);

		var listed = JsonElement.Parse(await listing.Content.ReadAsStringAsync()).GetProperty("accounts")
			.EnumerateArray().Single(a => a.GetProperty("aggregatorAccountId").GetString() == page.AggregatorAccountId);
		listed.GetProperty("alreadyImported").GetBoolean().Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldAnswer422ForAnEmptySelectionWithoutCallingTheAggregator() {
		var (tenantId, token, _) = await this._ReadyAsync();
		var calls = this._Fake().Requests.Count;

		using var response = await this._ImportAsync(tenantId, token);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		this._Fake().Requests.Count.Should().Be(calls);
	}

	// schedule -> due -> publish: the scheduled path reaches the aggregator too.
	[Fact]
	public async Task ItShouldPublishAScheduledPostThatBecameDueToAnImportedPage() {
		var page = await this._ImportedPageAsync("scheduled-page");
		var postId = await this._SeedPostAsync(page.TenantId, page.Text);
		using var scheduled = await this._SendAsync(
			HttpMethod.Post, $"/posts/{postId}/schedule", page.TenantId, page.Token,
			new { accountIds = new[] { page.AccountId }, scheduledAtLocal = "2099-08-26T07:00:00Z", timeZone = "Europe/Paris" }
		);
		scheduled.IsSuccessStatusCode.Should().BeTrue(await scheduled.Content.ReadAsStringAsync());
		await this._MakePublicationDueAsync(page.TenantId, postId);

		await this._RunDispatchAsync();
		var outcome = await this._RunQueuedPublishJobAsync(page.TenantId, postId);

		outcome.Should().BeOfType<JobOutcome.Success>();
		this._Fake().Posts.Should().ContainSingle(post => post.Body.Contains(page.Text));
		(await this._PublicationAsync(page.TenantId, postId)).Status.Should().Be(PublicationStatus.Published);
	}

	// Two imports of the same new page overlap on the unique index: the loser becomes a refresh.
	[Fact]
	public async Task ItShouldTurnALosingConcurrentInsertIntoARefreshOfTheWinnersRow() {
		var (tenantId, _, _) = await this._ReadyAsync();
		var id = $"z-facebook-{Guid.NewGuid():N}";
		await using var winnerScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var winnerDb = winnerScope.ServiceProvider.GetRequiredService<AppDbContext>();
		winnerDb.ScopeToTenant(tenantId);
		await using var winnerTx = await winnerDb.Database.BeginTransactionAsync();
		winnerDb.SocialAccount.Add(SocialAccount.ImportedFromAggregator(
			tenantId, SocialProvider.Facebook, AggregatorKind.Zernio, id, "winner", DateTime.UtcNow, null
		));
		await winnerDb.SaveChangesAsync();
		var winnerPid = await PostgresLockBarrier.GetBackendPidAsync(winnerDb);
		var loser = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			db.ScopeToTenant(tenantId);
			return await AggregatorAccountImporter.UpsertAsync(
				db, tenantId, AggregatorKind.Zernio,
				[new ChosenAggregatorAccount(id, SocialProvider.Facebook, "loser", AggregatorAccountHealth.Usable)], CancellationToken.None
			);
		});
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 1, winnerPid);

		await winnerTx.CommitAsync();

		var done = (await loser).Should().BeOfType<UpsertImportResult.Done>().Subject;
		done.Accounts.Should().ContainSingle().Which.Created.Should().BeFalse();
		(await this._RowsAsync(tenantId, id)).Should().ContainSingle().Which.DisplayHandle.Should().Be("loser");
	}

	[Fact]
	public async Task ItShouldImportForOneTenantWithoutTouchingAnotherTenantsRowOfTheSameAggregatorId() {
		var (tenantA, tokenA, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", "a-handle");
		var (_, tenantB) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.TechStartName);
		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			db.SocialAccount.Add(SocialAccount.ImportedFromAggregator(
				tenantB, SocialProvider.Facebook, AggregatorKind.Zernio, id, "b-original", DateTime.UtcNow, null
			));
			await db.SaveChangesAsync();
		}

		using var response = await this._ImportAsync(tenantA, tokenA, id);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._RowsAsync(tenantB, id)).Should().ContainSingle().Which.DisplayHandle.Should().Be("b-original");
		var own = (await this._RowsAsync(tenantA, id)).Should().ContainSingle().Subject;
		own.TenantId.Should().Be(tenantA);
		own.DisplayHandle.Should().Be("a-handle");
	}

	private sealed class FacebookOff : IProviderAvailability {
		public bool IsEnabled(SocialProvider provider) {
			return provider != SocialProvider.Facebook;
		}
	}

	// Null when publish-now queued nothing (the destination was refused up front).
	private async Task<JobOutcome?> _RunQueuedPublishJobAsync(Guid tenantId, Guid postId, int attempts = 0) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var publication = await db.Publication.SingleOrDefaultAsync(p => p.PostId == postId);
		if (publication is null) {
			return null;
		}

		// Payload is jsonb: match it in memory.
		var job = (await db.JobQueue
			.Where(item => item.JobType == PublishingJobs.PublishPublicationV1JobType)
			.ToListAsync()).SingleOrDefault(item => item.Payload.Contains(publication.GetRequiredId().ToString()));
		if (job is null) {
			return null;
		}

		return await scope.ServiceProvider.GetRequiredService<PublishPublicationJobHandler>().HandleAsync(
			new JobContext {
				JobId = job.Id ?? Guid.NewGuid(),
				JobType = job.JobType,
				Payload = job.Payload,
				Attempts = attempts,
				MaxAttempts = 3,
				TenantId = tenantId,
			},
			CancellationToken.None
		);
	}

	private async Task _RunDispatchAsync() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		// Facts of this class run one after another on their own database: earlier publish-now
		// jobs would collide with the dispatcher's keyed enqueue of the same due publications.
		await scope.ServiceProvider.GetRequiredService<AppDbContext>().JobQueue
			.Where(item => item.JobType == PublishingJobs.PublishPublicationV1JobType)
			.ExecuteDeleteAsync();
		await scope.ServiceProvider.GetRequiredService<DispatchDuePostsJob>().HandleAsync(
			new JobContext {
				JobId = Guid.NewGuid(),
				JobType = DispatchDuePostsJob.JobKey,
				Payload = "{}",
				Attempts = 0,
				MaxAttempts = 3,
			},
			CancellationToken.None
		);
	}

	private async Task _MakePublicationDueAsync(Guid tenantId, Guid postId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var publication = await db.Publication.SingleAsync(p => p.PostId == postId);
		publication.ScheduledAtUtc = DateTime.UtcNow.AddMinutes(-5);
		await db.SaveChangesAsync();
	}

	// The run that is now waiting to retry: in progress, written through the transition service.
	private async Task _MarkInProgressAsync(Guid tenantId, Guid postId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var publication = await db.Publication.AsNoTracking().SingleAsync(p => p.PostId == postId);
		(await scope.ServiceProvider.GetRequiredService<IPublicationStatusTransitionService>().MarkInProgressAsync(
			new MarkPublicationInProgressArgs(publication.GetRequiredId(), tenantId), CancellationToken.None
		)).Should().BeTrue();
	}

	private async Task<ImportedPage> _ImportedPageAsync(string handle) {
		var (tenantId, token, _) = await this._ReadyAsync();
		var id = this._ListOnFake("facebook", handle);
		using var imported = await this._ImportAsync(tenantId, token, id);
		var accountId = JsonElement.Parse(await imported.Content.ReadAsStringAsync())
			.GetProperty("accounts")[0].GetProperty("id").GetGuid();
		return new ImportedPage(tenantId, token, accountId, id, $"hello from the import spec {Guid.NewGuid():N}");
	}

	private async Task _PublishNowAsync(ImportedPage page, Guid postId) {
		using var _ = await this._SendAsync(
			HttpMethod.Post, $"/posts/{postId}/publish-now", page.TenantId, page.Token,
			new { accountIds = new[] { page.AccountId } }
		);
	}

	private async Task _DisconnectAsync(ImportedPage page) {
		using var response = await this._SendAsync(
			HttpMethod.Post, $"/social-accounts/{page.AccountId}/disconnect", page.TenantId, page.Token
		);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	// The job must have run (a queued job, not a refusal up front) and stored the translated
	// reason with no free-text cause.
	private async Task _AssertDisconnectedNotPostedAsync(ImportedPage page, Guid postId, JobOutcome? outcome) {
		outcome.Should().NotBeNull("the queued job has to run for the session to refuse the page");
		this._Fake().Posts.Should().NotContain(post => post.Body.Contains(page.Text));
		var publication = (await this._PublicationsAsync(page.TenantId, postId)).Should().ContainSingle().Subject;
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureReason.Should().Be(PublicationFailureReason.AccountDisconnected);
		publication.LastError.Should().BeNull();
	}

	private async Task<List<Publication>> _PublicationsAsync(Guid tenantId, Guid postId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		return await db.Publication.AsNoTracking().Where(p => p.PostId == postId).ToListAsync();
	}

	// A page repaired on the aggregator and re-synced resumes its paused posts exactly like a
	// native reconnect: future ones go back to Scheduled, past-due ones stay Paused, a post
	// parked for review is never touched (it could be sent twice).
	[Fact]
	public async Task ItShouldResumeTheFuturePausedPostsOfARepairedPageOnResync() {
		var page = await this._BrokenPageAsync("repaired-page", SocialAccountStatus.NeedsReconnect);
		var future = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2));
		var pastDue = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(-1));
		var review = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(3), PublicationFailureCategory.NeedsReview);

		await this._RepairAndResyncAsync(page);

		(await this._StatusOfAsync(page, future)).Should().Be(PublicationStatus.Scheduled);
		var late = await this._PublicationByIdAsync(page, pastDue);
		late.Status.Should().Be(PublicationStatus.Paused);
		late.FailureReason.Should().Be(PublicationFailureReason.MissedWhilePaused);
		(await this._StatusOfAsync(page, review)).Should().Be(PublicationStatus.Paused);
	}

	[Fact]
	public async Task ItShouldResumeThePausedPostsOfADisconnectedPageThatIsImportedAgain() {
		var page = await this._BrokenPageAsync("reimported-page", SocialAccountStatus.Revoked);
		var future = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2));

		await this._RepairAndResyncAsync(page);

		(await this._StatusOfAsync(page, future)).Should().Be(PublicationStatus.Scheduled);
	}

	[Fact]
	public async Task ItShouldMoveNothingWhenThePageIsAlreadyActiveOrStillBrokenOrCannotPost() {
		var active = await this._BrokenPageAsync("already-active", SocialAccountStatus.Active);
		var stillBroken = await this._BrokenPageAsync("still-broken", SocialAccountStatus.NeedsReconnect);
		var cannotPost = await this._BrokenPageAsync("cannot-post", SocialAccountStatus.NeedsReconnect);
		var paused = new List<(ImportedPage Page, Guid Id)>();
		foreach (var page in new[] { active, stillBroken, cannotPost }) {
			paused.Add((page, await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2))));
		}

		await this._ResyncAsync(active, AggregatorAccountHealth.Usable);
		await this._ResyncAsync(stillBroken, AggregatorAccountHealth.NeedsReconnection);
		await this._ResyncAsync(cannotPost, AggregatorAccountHealth.CannotPost);

		foreach (var (page, id) in paused) {
			(await this._StatusOfAsync(page, id)).Should().Be(PublicationStatus.Paused, page.Text);
		}
	}

	// Both re-syncs are held on the account row (its lock is taken by the activation itself), then
	// released together: each must answer OK and the post is resumed, never sent twice.
	[Fact]
	public async Task ItShouldResumeOnceWhenTwoResyncsOverlapOnTheAccountRow() {
		var page = await this._BrokenPageAsync("raced-page", SocialAccountStatus.NeedsReconnect);
		var future = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2));
		this._SetHealthOnFake(page, AggregatorAccountHealth.Usable);
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var held = await db.Database.BeginTransactionAsync();
		await db.Database.SqlQuery<Guid>(
			$"""SELECT id AS "Value" FROM social_accounts WHERE id = {page.AccountId} FOR UPDATE"""
		).ToListAsync();

		var first = this._ImportAsync(page.TenantId, page.Token, page.AggregatorAccountId);
		var second = this._ImportAsync(page.TenantId, page.Token, page.AggregatorAccountId);
		await Task.Delay(TimeSpan.FromSeconds(2));
		first.IsCompleted.Should().BeFalse("the account row is held");
		second.IsCompleted.Should().BeFalse("the account row is held");
		await held.CommitAsync();

		var answers = await Task.WhenAll(first, second);
		answers.Should().OnlyContain(answer => answer.StatusCode == HttpStatusCode.OK);
		(await this._StatusOfAsync(page, future)).Should().Be(PublicationStatus.Scheduled);
		foreach (var answer in answers) {
			answer.Dispose();
		}
	}

	// The activation and the resume commit together: a resume that fails leaves the page needing
	// reconnection, so the next re-sync does both again instead of seeing an active page.
	[Fact]
	public async Task ItShouldLeaveThePageNeedingReconnectionWhenTheResumeFailsAndRepairBothOnTheNextResync() {
		var page = await this._BrokenPageAsync("resume-fails", SocialAccountStatus.NeedsReconnect);
		var future = await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2));
		this._SetHealthOnFake(page, AggregatorAccountHealth.Usable);
		var trigger = $"fail_resume_{Guid.NewGuid():N}";
		await this._ExecuteAsync(
			$"CREATE FUNCTION {trigger}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'resume fails'; END $$ LANGUAGE plpgsql; "
			+ $"CREATE TRIGGER {trigger} BEFORE UPDATE ON publications FOR EACH ROW WHEN (OLD.id = '{future}') EXECUTE FUNCTION {trigger}()"
		);

		using var failed = await this._ImportAsync(page.TenantId, page.Token, page.AggregatorAccountId);

		failed.StatusCode.Should().NotBe(HttpStatusCode.OK);
		(await this._RowsAsync(page.TenantId, page.AggregatorAccountId)).Should().ContainSingle()
			.Which.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		(await this._StatusOfAsync(page, future)).Should().Be(PublicationStatus.Paused);
		await this._ExecuteAsync($"DROP TRIGGER {trigger} ON publications; DROP FUNCTION {trigger}()");

		await this._ResyncAsync(page, AggregatorAccountHealth.Usable);

		(await this._RowsAsync(page.TenantId, page.AggregatorAccountId)).Should().ContainSingle()
			.Which.Status.Should().Be(SocialAccountStatus.Active);
		(await this._StatusOfAsync(page, future)).Should().Be(PublicationStatus.Scheduled);
	}

	// One import, three pages: only the repaired one has its posts resumed.
	[Fact]
	public async Task ItShouldResumeOnlyTheRepairedPageWhenOneImportCarriesSeveral() {
		var repaired = await this._BrokenPageAsync("batch-repaired", SocialAccountStatus.NeedsReconnect);
		var broken = await this._BrokenPageAsync("batch-broken", SocialAccountStatus.NeedsReconnect);
		var active = await this._BrokenPageAsync("batch-active", SocialAccountStatus.Active);
		var posts = new List<(ImportedPage Page, Guid Id)>();
		foreach (var page in new[] { repaired, broken, active }) {
			posts.Add((page, await this._SeedPausedAsync(page, DateTime.UtcNow.AddHours(2))));
		}

		this._SetHealthOnFake(repaired, AggregatorAccountHealth.Usable);
		this._SetHealthOnFake(broken, AggregatorAccountHealth.NeedsReconnection);
		using var response = await this._ImportAsync(
			repaired.TenantId, repaired.Token, repaired.AggregatorAccountId, broken.AggregatorAccountId, active.AggregatorAccountId
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._StatusOfAsync(repaired, posts[0].Id)).Should().Be(PublicationStatus.Scheduled);
		(await this._StatusOfAsync(broken, posts[1].Id)).Should().Be(PublicationStatus.Paused);
		(await this._StatusOfAsync(active, posts[2].Id)).Should().Be(PublicationStatus.Paused);
	}

	private async Task _ExecuteAsync(string sql) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		await db.Database.ExecuteSqlRawAsync(sql);
	}

	// An imported page forced into the given state, as a refused post would leave it.
	private async Task<ImportedPage> _BrokenPageAsync(string handle, SocialAccountStatus status) {
		var page = await this._ImportedPageAsync(handle);
		await this._SetStatusAsync(page.TenantId, page.AggregatorAccountId, status);
		return page;
	}

	private async Task _ResyncAsync(ImportedPage page, AggregatorAccountHealth health) {
		this._SetHealthOnFake(page, health);
		using var response = await this._ImportAsync(page.TenantId, page.Token, page.AggregatorAccountId);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private Task _RepairAndResyncAsync(ImportedPage page) {
		return this._ResyncAsync(page, AggregatorAccountHealth.Usable);
	}

	private void _SetHealthOnFake(ImportedPage page, AggregatorAccountHealth health) {
		var fake = this._Fake();
		var listed = fake.Accounts.Single(a => a.Id == page.AggregatorAccountId);
		fake.Accounts.Remove(listed);
		fake.Accounts.Add(listed with { Health = health });
	}

	private async Task<Guid> _SeedPausedAsync(
		ImportedPage page, DateTime scheduledAtUtc, PublicationFailureCategory category = PublicationFailureCategory.Reconnect
	) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var postId = await this._SeedPostAsync(page.TenantId, page.Text);
		var publication = new Publication {
			TenantId = page.TenantId,
			PostId = postId,
			SocialAccountId = page.AccountId,
			ScheduledAtUtc = scheduledAtUtc,
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = $"resume-{Guid.NewGuid():N}",
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();
		// Only the transition service writes a status: pause the way a refused post does.
		await scope.ServiceProvider.GetRequiredService<IPublicationStatusTransitionService>().MarkPausedAsync(
			new MarkPublicationPausedArgs(publication.GetRequiredId(), page.TenantId, null, category, null),
			CancellationToken.None
		);
		return publication.GetRequiredId();
	}

	private async Task<Publication> _PublicationByIdAsync(ImportedPage page, Guid publicationId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(page.TenantId);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.Id == publicationId);
	}

	private async Task<PublicationStatus> _StatusOfAsync(ImportedPage page, Guid publicationId) {
		return (await this._PublicationByIdAsync(page, publicationId)).Status;
	}

	private sealed record ImportedPage(Guid TenantId, string Token, Guid AccountId, string AggregatorAccountId, string Text);

	private async Task<Publication> _PublicationAsync(Guid tenantId, Guid postId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.PostId == postId);
	}

	private async Task<Guid> _SeedPostAsync(Guid tenantId, string body) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var author = await db.User.SingleAsync(u => u.Email == TestConstants.AcmeAdminEmail);
		var post = new Modules.Posts.Entities.Post {
			TenantId = tenantId,
			Body = body,
			CreatedByUserId = author.GetRequiredId(),
		};
		db.Post.Add(post);
		await db.SaveChangesAsync();
		return post.GetRequiredId();
	}

	private async Task<List<SocialAccount>> _RowsAsync(Guid tenantId, string aggregatorAccountId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		return await db.SocialAccount.AsNoTracking()
			.Where(a => a.ExternalAccountId == aggregatorAccountId && !a.IsDeleted)
			.ToListAsync();
	}

	private async Task _SetStatusAsync(Guid tenantId, string aggregatorAccountId, SocialAccountStatus status) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(tenantId);
		var account = await db.SocialAccount.SingleAsync(a => a.ExternalAccountId == aggregatorAccountId);
		account.Status = status;
		await db.SaveChangesAsync();
	}

	private async Task<int> _AuditCountAsync(Guid socialAccountId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		return await db.AuditLog.CountAsync(log =>
			log.Action == AggregatorAuditActions.Aggregator.Account.Imported && log.TargetId == socialAccountId);
	}

	private string _ListOnFake(string platform, string handle) {
		var id = $"z-{platform}-{Guid.NewGuid():N}";
		this._Fake().Accounts.Add(new FakeAggregatorAccount(id, platform, handle));
		return id;
	}

	private Task<HttpResponseMessage> _ImportAsync(Guid tenantId, string token, params string[] ids) {
		return this._SendAsync(
			HttpMethod.Post, ImportAggregatorAccountsForTenantSpec._ImportUrl, tenantId, token,
			new { aggregatorAccountIds = ids }
		);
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

	private async Task<(Guid TenantId, string Token)> _LoginAsync() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
		var token = await this._AuthClient.LoginAsync(TestConstants.AcmeAdminEmail, TestConstants.SeedPassword);
		// The fixture's database is shared: start from a keyless tenant.
		using var _ = await this._SendAsync(HttpMethod.Delete, ImportAggregatorAccountsForTenantSpec._KeyUrl, tenantId, token);
		return (tenantId, token);
	}

	private async Task<(Guid TenantId, string Token, string Key)> _ReadyAsync() {
		var (tenantId, token) = await this._LoginAsync();
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		this._Fake().ValidKeys.Add(key);
		using var saved = await this._SendAsync(
			HttpMethod.Put, ImportAggregatorAccountsForTenantSpec._KeyUrl, tenantId, token, new { apiKey = key }
		);
		saved.StatusCode.Should().Be(HttpStatusCode.OK);
		return (tenantId, token, key);
	}

	private async Task<string> _CreateViewOnlyMemberAsync(Guid tenantId) {
		var email = $"agg-import-{Guid.NewGuid():N}@example.com";
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var user = new Modules.Users.Entities.User {
			Email = email,
			Password = Modules.Auth.Utils.PasswordUtils.HashPassword(TestConstants.SeedPassword),
			IsVerified = true,
			Status = Modules.Users.Entities.UserStatus.Active,
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		var account = Modules.Users.Entities.UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		db.UserAccount.Add(account);
		await db.SaveChangesAsync();
		return email;
	}
}
