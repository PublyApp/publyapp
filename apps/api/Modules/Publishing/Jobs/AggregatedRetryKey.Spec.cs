using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Jobs;

// Which key a second send uses. The fake answers a known key with its first post, as the real
// service does for 24 hours: a new key is a second post, so it needs proof that the first failed.
public sealed class AggregatedRetryKeySpec : IClassFixture<ApiFixture> {
	private const string _Published =
		"""{"post":{"_id":"zp-ok","status":"published","platforms":[{"status":"published","platformPostId":"fb-ok"}]}}""";
	private const string _Processing =
		"""{"post":{"_id":"zp-1","status":"publishing","platforms":[{"status":"processing"}]}}""";

	private readonly ApiFixture _Fixture;
	private readonly Dictionary<string, string> _Held = [];
	private readonly List<string> _Keys = [];
	private readonly Queue<(HttpStatusCode Status, string Json, bool Saved)> _Answers = new();

	public AggregatedRetryKeySpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Fake.GetPostResponder = null;
		this._Fake.PostResponder = this._AnswerLikeZernio;
	}

	private FakeAggregatorServer _Fake {
		get { return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>(); }
	}

	[Theory]
	[InlineData("quota_exhausted")]
	[InlineData("user_content")]
	[InlineData("auth_expired")]
	public async Task ItShouldSendUnderANewKeyWhenTheFirstPostWasRefusedForGood(string category) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed(category));

		await this._RunAsync(seeded);
		await this._ReconnectAsync(seeded);
		if ((await this._RowAsync(seeded)).Status != PublicationStatus.InProgress) {
			await this._RetryAsync(seeded);
		}

		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(2).And.OnlyHaveUniqueItems();
		this._Keys[0].Should().Be(seeded.IdempotencyKey);
		(await this._RowAsync(seeded)).ExternalRecordId.Should().Be("fb-ok");
		(await this._AccountStatusAsync(seeded)).Should().Be(
			SocialAccountStatus.Active, "the retry reads the new answer, not the old refusal"
		);
	}

	[Fact]
	public async Task ItShouldSendUnderANewKeyWhenTheRefusalArrivedLater() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.Created, AggregatedRetryKeySpec._Processing);
		await this._RunAsync(seeded);
		this._Fake.GetPostResponder = _ => (HttpStatusCode.OK, AggregatedRetryKeySpec._Failed("auth_expired"));

		await this._ReadAsync(seeded);
		await this._ReconnectAsync(seeded);
		await this._RetryAsync(seeded);
		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(2).And.OnlyHaveUniqueItems();
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		(await this._AccountStatusAsync(seeded)).Should().Be(SocialAccountStatus.Active);
	}

	[Theory]
	[InlineData(207, "failed", "platform_error")]
	[InlineData(207, "failed", "platform_rate_limit")]
	[InlineData(207, "failed", "user_abuse")]
	[InlineData(207, "failed", "user_content", 2)]
	[InlineData(207, "failed", "system_error")]
	[InlineData(207, "failed", "unknown")]
	[InlineData(207, "failed", "something_new")]
	// Not terminal: the aggregator may still send this post by itself.
	[InlineData(207, "scheduled", "quota_exhausted")]
	[InlineData(500, "", "")]
	[InlineData(502, "", "")]
	[InlineData(503, "", "")]
	[InlineData(202, "", "")]
	[InlineData(429, "", "")]
	[InlineData(401, "", "")]
	public async Task ItShouldKeepTheKeyWithoutProofThatTheFirstPostFailed(
		int status, string postStatus, string category, int attempts = 1
	) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		var json = postStatus.Length == 0 ? "{}" : AggregatedRetryKeySpec._Failed(category, postStatus, attempts);
		this._Next((HttpStatusCode)status, json, saved: status is not (401 or 429));

		await this._RunAsync(seeded);
		if ((await this._RowAsync(seeded)).Status != PublicationStatus.InProgress) {
			await this._ReconnectAsync(seeded);
			await this._RetryAsync(seeded);
		}

		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(2).And.OnlyContain(key => key == seeded.IdempotencyKey);
	}

	[Theory]
	[InlineData(500)]
	[InlineData(502)]
	[InlineData(202)]
	public async Task ItShouldJournalAnAnswerThatProvesNothingAsUnknown(int status) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next((HttpStatusCode)status, "{}");

		await this._RunAsync(seeded);

		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await db.PublishAttempt.SingleAsync(a => a.PublicationId == seeded.Id))
			.SubmissionState.Should().Be(SubmissionState.Unknown);
	}

	[Fact]
	public async Task ItShouldKeepTheKeyWhenTheWorkerDiedDuringTheSend() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.Created, AggregatedRetryKeySpec._Published, saved: true);
		this._Fake.PostResponder = () => {
			this._AnswerLikeZernio();
			throw new InvalidOperationException("the worker died here");
		};
		var dead = async () => await this._RunAsync(seeded);
		await dead.Should().ThrowAsync<InvalidOperationException>();
		this._Fake.PostResponder = this._AnswerLikeZernio;

		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(2).And.OnlyContain(key => key == seeded.IdempotencyKey);
		this._Held.Should().ContainSingle("the replay found the first post instead of making another");
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldKeepTheKeyWhenTheMemberRetriesAPostParkedForReview() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.Created, AggregatedRetryKeySpec._Processing);
		await this._RunAsync(seeded);
		await this._ReadAsync(seeded);
		(await this._RowAsync(seeded)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);

		await this._RetryAsync(seeded);
		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(2).And.OnlyContain(key => key == seeded.IdempotencyKey);
	}

	// Lost answer, then the replay says what became of that very post.
	[Fact]
	public async Task ItShouldMoveToANewKeyWhenAReplayProvesTheLostPostFailed() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.BadGateway, "{}");
		await this._RunAsync(seeded);
		this._Held[seeded.IdempotencyKey] = AggregatedRetryKeySpec._Failed("auth_expired");

		await this._RunAsync(seeded);
		await this._ReconnectAsync(seeded);
		await this._RetryAsync(seeded);
		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(3);
		this._Keys.Take(2).Should().OnlyContain(key => key == seeded.IdempotencyKey);
		this._Keys[2].Should().NotBe(seeded.IdempotencyKey);
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldCountTheReplayWindowFromTheFirstSendOfTheCurrentKey() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed("user_content"));
		await this._RunAsync(seeded);
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			var yesterday = DateTime.UtcNow.AddHours(-30);
			await db.PublishAttempt.Where(a => a.PublicationId == seeded.Id)
				.ExecuteUpdateAsync(set => set.SetProperty(a => a.CreatedAt, yesterday));
		}

		await this._RetryAsync(seeded);
		this._Next(HttpStatusCode.BadGateway, "{}");
		await this._RunAsync(seeded);
		await this._RunAsync(seeded);

		this._Keys.Should().HaveCount(3);
		this._Keys[2].Should().Be(this._Keys[1]).And.NotBe(this._Keys[0]);
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldSendOnceWhenTwoRetriesRaceEachOther() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed("user_content"));
		await this._RunAsync(seeded);

		var results = await Task.WhenAll(this._TryRetryAsync(seeded), this._TryRetryAsync(seeded));

		results.Count(result => result == RetryTransitionResult.Retried).Should().Be(1);
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			(await db.JobQueue.CountAsync(j => j.IdempotencyKey == seeded.IdempotencyKey)).Should().Be(1);
		}

		await this._RunAsync(seeded);
		await this._RunAsync(seeded);
		this._Keys.Should().HaveCount(2, "a second job on the settled row sends nothing").And.OnlyHaveUniqueItems();
	}

	[Fact]
	public async Task ItShouldNotLetALateFailureOfTheFirstPostSettleTheSecond() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed("user_content"));
		await this._RunAsync(seeded);
		await this._RetryAsync(seeded);
		var late = new PublishResult.AccountFailure("refused") { SpendsKey = true };
		var during = PublicationStatus.Scheduled;
		var second = string.Empty;
		this._Fake.PostResponder = () => {
			// While the second call is open, no post id is stored.
			this._SettleAsync(seeded, late).GetAwaiter().GetResult();
			var row = this._RowAsync(seeded).GetAwaiter().GetResult();
			(during, second) = (row.Status, row.IdempotencyKey);
			return (HttpStatusCode.Created, AggregatedRetryKeySpec._Processing.Replace("zp-1", "zp-2", StringComparison.Ordinal));
		};

		await this._RunAsync(seeded);
		await this._SettleAsync(seeded, late);

		during.Should().Be(PublicationStatus.InProgress);
		second.Should().NotBe(seeded.IdempotencyKey);
		var after = await this._RowAsync(seeded);
		after.Status.Should().Be(PublicationStatus.InProgress);
		after.AggregatorPostId.Should().Be("zp-2");
		after.IdempotencyKey.Should().Be(second);
		(await this._AccountStatusAsync(seeded)).Should().Be(SocialAccountStatus.Active);
	}

	// The report lands after the run checked the row and before the answer of the second call.
	[Fact]
	public async Task ItShouldKeepTheFirstPostOnlineWhenItIsReportedDuringTheSecondCall() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Next(HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed("user_content"));
		await this._RunAsync(seeded);
		await this._RetryAsync(seeded);
		this._Fake.PostResponder = () => {
			this._SettleAsync(seeded, new PublishResult.Published("fb-old", "https://facebook.example/fb-old", "zp-1"))
				.GetAwaiter().GetResult();
			return (HttpStatusCode.MultiStatus, AggregatedRetryKeySpec._Failed("auth_expired"));
		};

		await this._RunAsync(seeded);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.Published);
		row.ExternalRecordId.Should().Be("fb-old");
		(await this._AccountStatusAsync(seeded)).Should().Be(SocialAccountStatus.Active);
	}

	private static string _Failed(string category, string postStatus = "failed", int attempts = 1) {
		return "{\"post\":{\"_id\":\"zp-1\",\"status\":\"" + postStatus
			+ "\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"" + category + "\",\"publishAttempts\":" + attempts + "}]}}";
	}

	private void _Next(HttpStatusCode status, string json, bool saved = true) {
		this._Answers.Enqueue((status, json, saved));
	}

	private (HttpStatusCode Status, string Json) _AnswerLikeZernio() {
		var key = this._Fake.Posts.Last().IdempotencyKey ?? string.Empty;
		this._Keys.Add(key);
		if (this._Held.TryGetValue(key, out var first)) {
			return (HttpStatusCode.OK, first);
		}

		var (status, json, saved) = this._Answers.TryDequeue(out var next)
			? next
			: (HttpStatusCode.Created, AggregatedRetryKeySpec._Published, true);
		if (saved && json != "{}") {
			this._Held[key] = json;
		}

		return (status, json);
	}

	private Task<JobOutcome> _RunAsync(SeededAggregatedPublication seeded) {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload { PublicationId = seeded.Id, IdempotencyKey = seeded.IdempotencyKey }
		);
	}

	private Task<JobOutcome> _ReadAsync(SeededAggregatedPublication seeded) {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(seeded.Id, "zp-1")
		);
	}

	private async Task _RetryAsync(SeededAggregatedPublication seeded) {
		(await this._TryRetryAsync(seeded)).Should().Be(RetryTransitionResult.Retried);
	}

	// The steps of the retry endpoint, in its order.
	private async Task<RetryTransitionResult> _TryRetryAsync(SeededAggregatedPublication seeded) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(seeded.TenantId);
		var retries = scope.ServiceProvider.GetRequiredService<IPublicationRetryService>();
		if (await retries.CheckAsync(seeded.Id, CancellationToken.None) is not RetryEligibility.Eligible eligible) {
			return RetryTransitionResult.NotRetryable;
		}

		var moved = await scope.ServiceProvider.GetRequiredService<IPublicationStatusTransitionService>().RetryAsync(
			new RetryPublicationArgs(seeded.Id, seeded.TenantId, eligible.WasNeedsReview), CancellationToken.None
		);
		if (moved == RetryTransitionResult.Retried) {
			await retries.EnqueueAsync(seeded.Id, eligible.IdempotencyKey, CancellationToken.None);
		}

		return moved;
	}

	private async Task _SettleAsync(SeededAggregatedPublication seeded, PublishResult result) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		db.ScopeToTenant(seeded.TenantId);
		await new AggregatedPublicationSettler(
			db, new PublicationStatusTransitionService(db), NullLogger<AggregatedPublicationSettler>.Instance
		).SettleAsync(seeded.Id, "zp-1", result, CancellationToken.None, ownSend: true);
	}

	private async Task _ReconnectAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await db.SocialAccount.Where(a => a.Id == seeded.AccountId)
			.ExecuteUpdateAsync(set => set.SetProperty(a => a.Status, SocialAccountStatus.Active));
		await db.AggregatorConnection.Where(c => c.Id == seeded.ConnectionId)
			.ExecuteUpdateAsync(set => set.SetProperty(c => c.Status, Aggregators.Entities.AggregatorConnectionStatus.Active));
	}

	private async Task<SocialAccountStatus> _AccountStatusAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return (await db.SocialAccount.AsNoTracking().SingleAsync(a => a.Id == seeded.AccountId)).Status;
	}

	private async Task<Publication> _RowAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.Id);
	}
}
