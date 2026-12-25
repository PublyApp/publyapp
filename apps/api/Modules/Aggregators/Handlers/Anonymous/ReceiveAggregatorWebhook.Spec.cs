using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

using FluentAssertions;

using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Aggregators.Webhooks;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Anonymous;

// Signed deliveries of the aggregator against real rows: what a delivery may change, and that
// it can never reach another organisation.
public sealed class ReceiveAggregatorWebhookSpec : IClassFixture<ApiFixture> {
	private const string _Published = "post.platform.published";
	private const string _Failed = "post.platform.failed";
	private const string _Cancelled = "post.cancelled";

	private readonly ApiFixture _Fixture;

	public ReceiveAggregatorWebhookSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	private sealed record Waiting(SeededAggregatedPublication Seeded, string PostId, string Secret);

	[Fact]
	public async Task ItShouldPublishOnAValidDeliveryAndChangeNothingWhenItIsReplayed() {
		var waiting = await this._WaitingAsync();
		var body = ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting);

		(await this._DeliverAsync(waiting, body)).Should().Be(HttpStatusCode.OK);
		var first = await this._RowAsync(waiting);
		(await this._DeliverAsync(waiting, body)).Should().Be(HttpStatusCode.OK);
		var replayed = await this._RowAsync(waiting);

		first.Status.Should().Be(PublicationStatus.Published);
		first.ExternalRecordId.Should().Be("fb-1");
		first.ExternalUrl.Should().Be("https://facebook.example/fb-1");
		replayed.UpdatedAt.Should().Be(first.UpdatedAt, "a replay writes nothing");
	}

	[Fact]
	public async Task ItShouldRefuseEveryUnprovenDeliveryWithTheSameAnswer() {
		var waiting = await this._WaitingAsync();
		var unsigned = await this._WaitingAsync(withSecret: false);
		var body = ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting);
		var good = ReceiveAggregatorWebhookSpec._Sign(body, waiting.Secret);
		var url = ReceiveAggregatorWebhookSpec._Url(waiting.Seeded.ConnectionId);

		var answers = new List<(HttpStatusCode Status, string Body)> {
			await this._PostAsync(url, body, null),
			await this._PostAsync(url, body, string.Empty),
			await this._PostAsync(url, body, ReceiveAggregatorWebhookSpec._Sign(body, "another secret")),
			await this._PostAsync(url, body + " ", good),
			await this._PostAsync(ReceiveAggregatorWebhookSpec._Url(Guid.NewGuid()), body, good),
			await this._PostAsync("/webhooks/aggregators/zernio/not-an-id", body, good),
			await this._PostAsync(url.Replace("zernio", "unknown", StringComparison.Ordinal), body, good),
			await this._PostAsync(
				ReceiveAggregatorWebhookSpec._Url(unsigned.Seeded.ConnectionId),
				body,
				ReceiveAggregatorWebhookSpec._Sign(body, string.Empty)
			),
		};

		answers.Should().OnlyContain(answer => answer.Status == HttpStatusCode.NotFound);
		// The path and the trace id echo the caller's own request; the rest must not differ.
		answers.Select(answer => ReceiveAggregatorWebhookSpec._WithoutEcho(answer.Body))
			.Distinct().Should().ContainSingle("a refusal explains nothing");
		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldNeverTouchAnotherOrganisationEvenWithAValidSignature() {
		var victim = await this._WaitingAsync();
		var caller = await this._WaitingAsync();

		// Signed by the caller's own secret, naming the other organisation's post and publication.
		foreach (var kind in new[] {
			ReceiveAggregatorWebhookSpec._Published,
			ReceiveAggregatorWebhookSpec._Failed,
			ReceiveAggregatorWebhookSpec._Cancelled,
		}) {
			(await this._DeliverAsync(caller, ReceiveAggregatorWebhookSpec._Body(kind, victim)))
				.Should().Be(HttpStatusCode.OK, "a foreign post is ignored without a hint");
		}

		// The same body and signature sent to the other organisation's own address.
		var body = ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, victim);
		(await this._PostAsync(
			ReceiveAggregatorWebhookSpec._Url(victim.Seeded.ConnectionId),
			body,
			ReceiveAggregatorWebhookSpec._Sign(body, caller.Secret)
		)).Status.Should().Be(HttpStatusCode.NotFound);

		var untouched = await this._RowAsync(victim);
		untouched.Status.Should().Be(PublicationStatus.InProgress);
		untouched.ExternalRecordId.Should().BeNull();
		(await this._RowAsync(caller)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldNotLetAPublicationIdAloneReachAnotherOrganisationsUnansweredPost() {
		var victim = await this._WaitingAsync();
		var caller = await this._WaitingAsync();
		await this._ForgetPostIdAsync(victim);

		await this._DeliverAsync(caller, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, victim));

		(await this._RowAsync(victim)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldIgnoreADeliveryOfAnOlderConnectionOfTheSameOrganisation() {
		var waiting = await this._WaitingAsync();
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await db.Publication.Where(p => p.Id == waiting.Seeded.Id)
				.ExecuteUpdateAsync(set => set.SetProperty(p => p.AggregatorConnectionId, Guid.NewGuid()));
		}

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));

		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Theory]
	[InlineData("message.received", "p-unknown", false)]
	[InlineData("webhook.test", null, false)]
	[InlineData("post.platform.published", "p-unknown", false)]
	[InlineData("post.platform.published", null, false)]
	[InlineData("post.platform.published", "same", true)]
	public async Task ItShouldAcknowledgeAndIgnoreWhatIsNotAResultOfOurPost(string kind, string? postId, bool test) {
		var waiting = await this._WaitingAsync();
		var id = postId == "same" ? waiting.PostId : postId;
		var post = id is null ? "null" : "{\"id\":\"" + id + "\"}";
		var body = "{\"id\":\"e1\",\"event\":\"" + kind + "\",\"test\":" + (test ? "true" : "false")
			+ ",\"post\":" + post + ",\"platform\":{\"platformPostId\":\"x\"}}";

		(await this._DeliverAsync(waiting, body)).Should().Be(HttpStatusCode.OK);
		(await this._DeliverAsync(waiting, "not json")).Should().Be(HttpStatusCode.OK);

		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Theory]
	[InlineData("user_content", PublicationStatus.Failed, PublicationFailureCategory.FixContent)]
	[InlineData("quota_exhausted", PublicationStatus.Failed, PublicationFailureCategory.RetryLater)]
	[InlineData("auth_expired", PublicationStatus.Paused, PublicationFailureCategory.Reconnect)]
	public async Task ItShouldFailWithACauseOnAFailureDelivery(
		string errorCategory, PublicationStatus status, PublicationFailureCategory category
	) {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = id => (HttpStatusCode.OK, "{\"post\":{\"_id\":\"" + id
			+ "\",\"status\":\"failed\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"" + errorCategory
			+ "\",\"publishAttempts\":1}]}}");

		await this._DeliverAsync(
			waiting,
			ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting, errorCategory)
		);

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(status);
		row.FailureCategory.Should().Be(category);
		row.LastError.Should().Be("Zernio could not publish the post: refused");
	}

	// The event has no try count: the read made on delivery decides, as the safety read does.
	[Theory]
	[InlineData("user_content", 1, PublicationStatus.Failed, PublicationFailureCategory.FixContent)]
	[InlineData("user_content", 3, PublicationStatus.Paused, PublicationFailureCategory.NeedsReview)]
	[InlineData("quota_exhausted", 1, PublicationStatus.Failed, PublicationFailureCategory.RetryLater)]
	[InlineData("quota_exhausted", 3, PublicationStatus.Paused, PublicationFailureCategory.NeedsReview)]
	public async Task ItShouldAskTheMemberWhenTheReadFindsSeveralZernioTries(
		string errorCategory, int attempts, PublicationStatus status, PublicationFailureCategory category
	) {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = id => (HttpStatusCode.OK, "{\"post\":{\"_id\":\"" + id
			+ "\",\"status\":\"failed\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"" + errorCategory
			+ "\",\"publishAttempts\":" + attempts + "}]}}");

		await this._DeliverAsync(
			waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting, errorCategory)
		);

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(status);
		row.FailureCategory.Should().Be(category);
	}

	// The report does not prove the post is offline: only a read that finds it final moves the key.
	[Theory]
	[InlineData("platform_rate_limit", "failed", true)]
	[InlineData("user_abuse", "failed", true)]
	[InlineData("platform_error", "failed", true)]
	[InlineData("system_error", "failed", true)]
	[InlineData("unknown", "failed", true)]
	[InlineData("platform_error", "publishing", false)]
	public async Task ItShouldParkAnUnprovenFailureThenLetALaterSuccessWin(
		string errorCategory, string postStatus, bool moved
	) {
		var waiting = await this._WaitingAsync();
		var sent = this._Fake.Posts.Count;
		this._Fake.GetPostResponder = id => (HttpStatusCode.OK, "{\"post\":{\"_id\":\"" + id + "\",\"status\":\"" + postStatus
			+ "\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"" + errorCategory + "\"}]}}");

		await this._DeliverAsync(
			waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting, errorCategory)
		);
		var parked = await this._RowAsync(waiting);
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));
		await this._DeliverAsync(
			waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting, errorCategory)
		);

		parked.Status.Should().Be(PublicationStatus.Paused);
		parked.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		parked.LastError.Should().Be("Zernio could not publish the post: refused");
		(parked.IdempotencyKey != waiting.Seeded.IdempotencyKey).Should().Be(moved);
		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.Published, "a failure told after the success takes nothing back");
		row.ExternalRecordId.Should().Be("fb-1");
		this._Fake.Posts.Count.Should().Be(sent);
	}

	[Fact]
	public async Task ItShouldKeepAPublishedPostPublishedWhenOlderDeliveriesArriveAfterIt() {
		var waiting = await this._WaitingAsync();

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Cancelled, waiting));

		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldPublishAParkedPostWhenTheDeliveryComesAfterTheSafetyRead() {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = null;
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			waiting.Seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(waiting.Seeded.Id, waiting.PostId)
		);
		(await this._RowAsync(waiting)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.Published);
		row.FailureCategory.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldRefuseTheOldSecretOnceTheKeyChangesAndLeaveThePostToTheSafetyRead() {
		var waiting = await this._WaitingAsync();
		var key = $"sk_{Guid.NewGuid():N}";
		this._Fake.ValidKeys.Add(key);
		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(waiting.Seeded.TenantId);
			(await scope.ServiceProvider.GetRequiredService<AggregatorConnectionService>()
				.SaveAsync(AggregatorKind.Zernio, key, CancellationToken.None))
				.Should().BeOfType<SaveAggregatorKeyResult.Saved>();
		}

		// Sent before the change, received after it.
		(await this._DeliverAsync(
			waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting)
		)).Should().Be(HttpStatusCode.NotFound);
		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.InProgress);

		this._Fake.GetPostResponder = id => (HttpStatusCode.OK, "{\"post\":{\"_id\":\"" + id
			+ "\",\"platforms\":[{\"status\":\"published\",\"platformPostId\":\"fb-1\"}]}}");
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			waiting.Seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(waiting.Seeded.Id, waiting.PostId)
		);
		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldParkACancelledPostForReview() {
		var waiting = await this._WaitingAsync();

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Cancelled, waiting));

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.Paused);
		row.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		row.LastError.Should().Contain("cancelled");
	}

	[Fact]
	public async Task ItShouldFindThePublicationByOurOwnIdWhenTheAnswerOfThePublishCallWasLost() {
		var waiting = await this._WaitingAsync();
		await this._ForgetPostIdAsync(waiting);

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));
		(await this._RowAsync(waiting)).Status.Should().Be(
			PublicationStatus.InProgress, "the publish run still owns the row: only a proof of success overtakes it"
		);

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));
		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.Published);
		row.AggregatorPostId.Should().Be(waiting.PostId);
	}

	// The first send failed, its key moved on, then the aggregator says it is online after all.
	[Theory]
	[InlineData(PublicationStatus.Failed)]
	[InlineData(PublicationStatus.Paused)]
	[InlineData(PublicationStatus.Scheduled)]
	[InlineData(PublicationStatus.InProgress)]
	public async Task ItShouldPublishAndSendNothingMoreWhenAnEarlierSendTurnsOutOnline(PublicationStatus status) {
		var waiting = await this._WaitingAsync();
		await this._MoveOnAsync(waiting, status);
		var sent = this._Fake.Posts.Count;

		this._Fake.Requests.Clear();
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));
		(await this._RowAsync(waiting)).Status.Should().Be(status, "a late failure says nothing about the next send");
		this._Fake.Requests.Should().BeEmpty("a failure that changes nothing is not worth a read");
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting));
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			waiting.Seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload { PublicationId = waiting.Seeded.Id, IdempotencyKey = waiting.Seeded.IdempotencyKey }
		);

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.Published);
		row.ExternalRecordId.Should().Be("fb-1");
		this._Fake.Posts.Count.Should().Be(sent);
	}

	[Fact]
	public async Task ItShouldLeaveAFailedRowAloneWhenANewerPublicationTookItsPlace() {
		var waiting = await this._WaitingAsync();
		await this._MoveOnAsync(waiting, PublicationStatus.Failed);
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			var row = await db.Publication.AsNoTracking().SingleAsync(p => p.Id == waiting.Seeded.Id);
			db.Publication.Add(new Publication {
				TenantId = row.TenantId,
				PostId = row.PostId,
				SocialAccountId = row.SocialAccountId,
				ScheduledAtUtc = row.ScheduledAtUtc,
				ScheduledTimeZone = row.ScheduledTimeZone,
				IdempotencyKey = "newer",
			});
			await db.SaveChangesAsync();
		}

		(await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Published, waiting)))
			.Should().Be(HttpStatusCode.OK);

		(await this._RowAsync(waiting)).Status.Should().Be(PublicationStatus.Failed);
	}

	[Theory]
	[InlineData(200, 1, PublicationStatus.Failed, true)]
	[InlineData(200, 2, PublicationStatus.Paused, true)]
	public async Task ItShouldReadThePostBeforeAFailureDeliverySpendsTheKey(
		int status, int attempts, PublicationStatus expected, bool moved
	) {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = id => ((HttpStatusCode)status, "{\"post\":{\"_id\":\"" + id
			+ "\",\"status\":\"failed\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"user_content\",\"publishAttempts\":"
			+ attempts + "}]}}");

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(expected);
		(row.IdempotencyKey != waiting.Seeded.IdempotencyKey).Should().Be(moved);
	}

	// No final or clear answer at delivery: nothing is settled, the safety read queued with the post decides.
	[Theory]
	[InlineData(200, "publishing", 3, 3, PublicationStatus.Paused)]
	[InlineData(200, "publishing", 3, 1, PublicationStatus.Failed)]
	[InlineData(503, "publishing", 1, 3, PublicationStatus.Paused)]
	[InlineData(404, "publishing", 1, 1, PublicationStatus.Failed)]
	public async Task ItShouldSettleNothingWhenTheReadOfTheDeliveryIsNotFinal(
		int status, string postStatus, int deliveryAttempts, int laterAttempts, PublicationStatus expected
	) {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = id => ((HttpStatusCode)status, ReceiveAggregatorWebhookSpec._Read(id, postStatus, deliveryAttempts));

		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));

		var open = await this._RowAsync(waiting);
		open.Status.Should().Be(PublicationStatus.InProgress);
		open.IdempotencyKey.Should().Be(waiting.Seeded.IdempotencyKey);
		this._Fake.GetPostResponder = id => (HttpStatusCode.OK, ReceiveAggregatorWebhookSpec._Read(id, "failed", laterAttempts));
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			waiting.Seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(waiting.Seeded.Id, waiting.PostId)
		);
		(await this._RowAsync(waiting)).Status.Should().Be(expected);
	}

	// When even the safety read gives no answer, the row is parked for the member: it never stays open.
	[Fact]
	public async Task ItShouldParkTheRowWhenTheSafetyReadAlsoGivesNoAnswer() {
		var waiting = await this._WaitingAsync();
		this._Fake.GetPostResponder = id => (HttpStatusCode.ServiceUnavailable, "{}");
		await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting));

		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			waiting.Seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(waiting.Seeded.Id, waiting.PostId)
		);

		(await this._RowAsync(waiting)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	private static string _Read(string id, string postStatus, int attempts) {
		return "{\"post\":{\"_id\":\"" + id + "\",\"status\":\"" + postStatus
			+ "\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"user_content\",\"publishAttempts\":" + attempts + "}]}}";
	}

	[Fact]
	public void ItShouldBoundTheBodyAndTheRateForAnAnonymousCaller() {
		var endpoint = this._Fixture.Factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
			.Single(e => e.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName == "ReceiveAggregatorWebhook");

		// Parenthesised, so that a missing limit fails instead of skipping the assertion.
		(endpoint.Metadata.GetMetadata<EnableRateLimitingAttribute>()?.PolicyName)
			.Should().Be(ApiRateLimitPolicies.AggregatorWebhook);
		(((IRequestSizeLimitMetadata?)endpoint.Metadata.GetMetadata<RequestSizeLimitAttribute>())?.MaxRequestBodySize)
			.Should().Be(256 * 1024);
	}

	// The aggregator waits five seconds for our answer.
	[Fact]
	public async Task ItShouldAnswerInTimeAndSettleNothingWhenTheReadOfThePostHangs() {
		var waiting = await this._WaitingAsync();
		this._Fake.BeforeGetPost = token => Task.Delay(Timeout.InfiniteTimeSpan, token);
		try {
			var clock = System.Diagnostics.Stopwatch.StartNew();
			(await this._DeliverAsync(waiting, ReceiveAggregatorWebhookSpec._Body(ReceiveAggregatorWebhookSpec._Failed, waiting)))
				.Should().Be(HttpStatusCode.OK);
			clock.Elapsed.Should().BeLessThan(TimeSpan.FromSeconds(5));
		} finally {
			this._Fake.BeforeGetPost = null;
		}

		var row = await this._RowAsync(waiting);
		row.Status.Should().Be(PublicationStatus.InProgress, "the safety read decides");
		row.IdempotencyKey.Should().Be(waiting.Seeded.IdempotencyKey);
	}

	private FakeAggregatorServer _Fake {
		get { return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>(); }
	}

	// A post the aggregator accepted and still processes, sent by the real publish job.
	private async Task<Waiting> _WaitingAsync(bool withSecret = true) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		var postId = $"zp-{Guid.NewGuid():N}";
		var secret = Guid.NewGuid().ToString("N");
		if (withSecret) {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			var stored = scope.ServiceProvider.GetRequiredService<ICredentialProtector>()
				.Protect(secret, AggregatorWebhookReceiver.SecretPurposeFor(AggregatorKind.Zernio));
			await scope.ServiceProvider.GetRequiredService<AppDbContext>().AggregatorConnection
				.Where(c => c.Id == seeded.ConnectionId)
				.ExecuteUpdateAsync(set => set.SetProperty(c => c.ProtectedWebhookSecret, stored));
		}

		this._Fake.PostResponder = () => (
			HttpStatusCode.Created,
			"{\"post\":{\"_id\":\"" + postId + "\",\"platforms\":[{\"status\":\"processing\"}]}}"
		);
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload { PublicationId = seeded.Id, IdempotencyKey = seeded.IdempotencyKey }
		);
		return new Waiting(seeded, postId, secret);
	}

	// The first send failed and the row went on, up to the given status, without its post id.
	private async Task _MoveOnAsync(Waiting waiting, PublicationStatus status) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await db.PublishAttempt.Where(a => a.PublicationId == waiting.Seeded.Id)
			.ExecuteUpdateAsync(set => set.SetProperty(a => a.SubmissionState, SubmissionState.Rejected));
		var (id, tenantId) = (waiting.Seeded.Id, waiting.Seeded.TenantId);
		var transitions = new PublicationStatusTransitionService(db);
		if (status == PublicationStatus.Paused) {
			await transitions.MarkPausedAsync(new MarkPublicationPausedArgs(id, tenantId, "refused"), CancellationToken.None);
		} else {
			await transitions.MarkFailedAsync(new MarkPublicationFailedArgs(id, tenantId, "refused"), CancellationToken.None);
		}

		if (status is PublicationStatus.Scheduled or PublicationStatus.InProgress) {
			await transitions.RetryAsync(new RetryPublicationArgs(id, tenantId), CancellationToken.None);
		}

		if (status == PublicationStatus.InProgress) {
			await transitions.MarkInProgressAsync(new MarkPublicationInProgressArgs(id, tenantId), CancellationToken.None);
		}

		await db.Publication.Where(p => p.Id == id).ExecuteUpdateAsync(set => set
			.SetProperty(p => p.AggregatorPostId, (string?)null)
			.SetProperty(p => p.IdempotencyKey, PublicationIdempotencyKey.After(waiting.Seeded.IdempotencyKey)));
	}

	private async Task _ForgetPostIdAsync(Waiting waiting) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await db.Publication.Where(p => p.Id == waiting.Seeded.Id)
			.ExecuteUpdateAsync(set => set.SetProperty(p => p.AggregatorPostId, (string?)null));
	}

	private async Task<Publication> _RowAsync(Waiting waiting) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.Id == waiting.Seeded.Id);
	}

	private async Task<HttpStatusCode> _DeliverAsync(Waiting to, string body) {
		return (await this._PostAsync(
			ReceiveAggregatorWebhookSpec._Url(to.Seeded.ConnectionId),
			body,
			ReceiveAggregatorWebhookSpec._Sign(body, to.Secret)
		)).Status;
	}

	private async Task<(HttpStatusCode Status, string Body)> _PostAsync(string url, string body, string? signature) {
		using var request = new HttpRequestMessage(HttpMethod.Post, url) {
			Content = new StringContent(body, Encoding.UTF8, "application/json"),
		};
		if (signature is not null) {
			request.Headers.TryAddWithoutValidation("X-Zernio-Signature", signature);
		}

		using var response = await this._Fixture.HttpClient.SendAsync(request);
		return (response.StatusCode, await response.Content.ReadAsStringAsync());
	}

	private static string _WithoutEcho(string body) {
		var problem = JsonNode.Parse(body)?.AsObject() ?? [];
		problem.Remove("instance");
		problem.Remove("traceId");
		return problem.ToJsonString();
	}

	private static string _Url(Guid connectionId) {
		return $"/webhooks/aggregators/zernio/{connectionId}";
	}

	private static string _Sign(string body, string secret) {
		return Convert.ToHexStringLower(
			HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(body))
		);
	}

	// The documented shape: https://docs.zernio.com/webhooks/social/post-platform-published
	private static string _Body(string kind, Waiting about, string errorCategory = "user_content") {
		return System.Text.Json.JsonSerializer.Serialize(new {
			id = $"evt-{Guid.NewGuid():N}",
			@event = kind,
			timestamp = "2026-12-24T10:00:00Z",
			post = new {
				id = about.PostId,
				content = "hello page",
				status = "publishing",
				metadata = new { publicationId = about.Seeded.Id },
			},
			platform = kind == ReceiveAggregatorWebhookSpec._Published
				? (object)new { name = "facebook", status = "published", platformPostId = "fb-1", publishedUrl = "https://facebook.example/fb-1" }
				: new { name = "facebook", status = "failed", error = "refused", errorCategory },
		});
	}
}
