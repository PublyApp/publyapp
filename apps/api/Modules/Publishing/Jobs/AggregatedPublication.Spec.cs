using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Jobs;

// A post the aggregator still processes: in progress until its result arrives, one safety
// read if none does. Real handlers and database, in-process fake aggregator.
public sealed class AggregatedPublicationSpec : IClassFixture<ApiFixture> {
	private const string _PendingPost =
		"""{"post":{"_id":"zp-1","status":"publishing","platforms":[{"platform":"facebook","status":"processing"}]}}""";

	private readonly ApiFixture _Fixture;
	private readonly CapturingLogger<AggregatedPublicationSettler> _Logger = new();

	public AggregatedPublicationSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	private FakeAggregatorServer _Fake {
		get { return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>(); }
	}

	[Fact]
	public async Task ItShouldKeepAProcessedPostInProgressAndPlanOneReadFifteenMinutesLater() {
		var seeded = await this._PublishPendingAsync();

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.InProgress);
		row.AggregatorPostId.Should().Be("zp-1");
		row.LastError.Should().BeNull();
		var delays = await this._ReadDelaysAsync(seeded);
		delays.Should().ContainSingle().Which.Should().BeInRange(890, 901);
	}

	[Fact]
	public async Task ItShouldNeitherSendNorPlanAnythingAgainWhenThePublishJobRunsTwice() {
		var seeded = await this._PublishPendingAsync();
		var sent = this._Fake.Posts.Count;

		var again = await this._RunPublishAsync(seeded);

		again.Should().BeOfType<JobOutcome.Cancelled>();
		this._Fake.Posts.Count.Should().Be(sent);
		(await this._ReadDelaysAsync(seeded)).Should().ContainSingle();
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldPublishFromTheSafetyReadAndReadOnlyOnce() {
		var seeded = await this._PublishPendingAsync();
		this._Answer("""{"post":{"_id":"zp-1","platforms":[{"status":"published","platformPostId":"fb-1","platformPostUrl":"https://facebook.example/fb-1"}]}}""");

		await this._RunReadAsync(seeded);
		var second = await this._RunReadAsync(seeded);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.Published);
		row.ExternalRecordId.Should().Be("fb-1");
		row.ExternalUrl.Should().Be("https://facebook.example/fb-1");
		second.Should().BeOfType<JobOutcome.Cancelled>("a settled row is never read again");
		this._Reads().Should().Be(1);
		(await this._JournalAsync(seeded)).Should().OnlyContain(state => state == SubmissionState.Accepted);
	}

	[Theory]
	[InlineData(200, AggregatedPublicationSpec._PendingPost, "has not confirmed")]
	[InlineData(503, "{}", "could not confirm")]
	[InlineData(404, "{}", "no longer has this post")]
	[InlineData(401, "{}", "key rejected; update it in Integrations")]
	[InlineData(200, """{"post":{"_id":"zp-1","platforms":[{"status":"cancelled"}]}}""", "cancelled")]
	public async Task ItShouldParkForReviewWithTheCauseWhenTheSafetyReadGivesNoFinalStatus(
		int status, string json, string cause
	) {
		var seeded = await this._PublishPendingAsync();
		this._Answer(json, (HttpStatusCode)status);

		await this._RunReadAsync(seeded);
		await this._RunReadAsync(seeded);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.Paused);
		row.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		row.LastError.Should().Contain("Zernio").And.Contain(cause);
		this._Reads().Should().Be(1);
		(await this._ReadDelaysAsync(seeded)).Should().ContainSingle("a read never plans another one");
	}

	[Theory]
	[InlineData("user_content", PublicationStatus.Failed, PublicationFailureCategory.FixContent, SocialAccountStatus.Active)]
	[InlineData("quota_exhausted", PublicationStatus.Failed, PublicationFailureCategory.RetryLater, SocialAccountStatus.Active)]
	[InlineData("auth_expired", PublicationStatus.Paused, PublicationFailureCategory.Reconnect, SocialAccountStatus.NeedsReconnect)]
	public async Task ItShouldReportALateFailureLikeAnImmediateOne(
		string errorCategory,
		PublicationStatus status,
		PublicationFailureCategory category,
		SocialAccountStatus accountStatus
	) {
		var seeded = await this._PublishPendingAsync();
		this._Answer("{\"post\":{\"_id\":\"zp-1\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\"" + errorCategory + "\"}]}}");

		await this._RunReadAsync(seeded);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(status);
		row.FailureCategory.Should().Be(category);
		row.LastError.Should().NotBeNullOrWhiteSpace();
		(await this._JournalAsync(seeded)).Should().OnlyContain(state => state == SubmissionState.Rejected);
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		(await db.SocialAccount.SingleAsync(a => a.Id == seeded.AccountId)).Status.Should().Be(accountStatus);
	}

	[Fact]
	public async Task ItShouldAcceptALateResultOnAParkedPostAndIgnoreEveryAnswerAfterThat() {
		var seeded = await this._PublishPendingAsync();
		await this._RunReadAsync(seeded);

		await this._SettleAsync(seeded, "zp-1", new PublishResult.ContentFailure("too long"));
		var refused = await this._RowAsync(seeded);
		refused.Status.Should().Be(PublicationStatus.Paused, "a parked row never becomes Failed");
		refused.FailureCategory.Should().Be(PublicationFailureCategory.FixContent);

		var published = new PublishResult.Published("fb-1", "https://facebook.example/fb-1", "zp-1");
		await this._SettleAsync(seeded, "zp-1", published);
		await this._SettleAsync(seeded, "zp-1", published);
		await this._SettleAsync(seeded, "zp-1", new PublishResult.Ambiguous("cancelled"));
		await this._SettleAsync(seeded, "zp-1", new PublishResult.ContentFailure("too long"));
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldIgnoreAnAnswerAboutAnotherPostOrFromAnotherTenant() {
		var seeded = await this._PublishPendingAsync();
		var published = new PublishResult.Published("fb-9", "https://facebook.example/fb-9", "zp-9");

		await this._SettleAsync(seeded, "zp-9", published);
		await this._SettleAsync(seeded with { TenantId = Guid.NewGuid() }, "zp-1", published);

		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldForgetTheEarlierPostIdWhenANewRunStarts() {
		var seeded = await this._PublishPendingAsync();
		await this._RunReadAsync(seeded);
		await using var db = await this._ScopedDbAsync(seeded);
		var transitions = new PublicationStatusTransitionService(db);

		await transitions.RetryAsync(new RetryPublicationArgs(seeded.Id, seeded.TenantId, true), CancellationToken.None);
		await transitions.MarkInProgressAsync(
			new MarkPublicationInProgressArgs(seeded.Id, seeded.TenantId), CancellationToken.None
		);
		await this._SettleAsync(seeded, "zp-1", new PublishResult.ContentFailure("an answer to the earlier run"));

		var row = await this._RowAsync(seeded);
		row.AggregatorPostId.Should().BeNull();
		row.Status.Should().Be(PublicationStatus.InProgress);
	}

	[Fact]
	public async Task ItShouldKeepAResultThatArrivedBeforeTheAnswerOfThePublishCall() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Fake.PostResponder = () => {
			// The result overtakes the answer: it lands while the call is still open.
			this._SettleAsync(
				seeded, "zp-1", new PublishResult.Published("fb-1", "https://facebook.example/fb-1", "zp-1")
			).GetAwaiter().GetResult();
			return (HttpStatusCode.Created, AggregatedPublicationSpec._PendingPost);
		};

		(await this._RunPublishAsync(seeded)).Should().BeOfType<JobOutcome.Success>();

		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		(await this._ReadDelaysAsync(seeded)).Should().BeEmpty();
		(await this._JournalAsync(seeded)).Should().OnlyContain(state => state == SubmissionState.Accepted);
	}

	[Fact]
	public async Task ItShouldParkForReviewWhenTheSafetyReadRunsOutOfAttempts() {
		var seeded = await this._PublishPendingAsync();

		// What a save that failed half-way leaves in the context must not reach the row.
		await this._GiveUpAsync(seeded, tracked => tracked.ExternalRecordId = "never saved");

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.Paused);
		row.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		row.LastError.Should().Contain("check the page");
		row.ExternalRecordId.Should().BeNull();
		(await this._JournalAsync(seeded)).Should().OnlyContain(state => state == SubmissionState.Unknown);
	}

	[Fact]
	public async Task ItShouldStayPublishedAndLogWhenTheAggregatorTakesTheSuccessBack() {
		var seeded = await this._PublishPendingAsync();
		var published = new PublishResult.Published("fb-1", "https://facebook.example/fb-1", "zp-1");
		await this._SettleAsync(seeded, "zp-1", published);
		await this._SettleAsync(seeded, "zp-1", published);
		this._Logger.Entries.Should().BeEmpty("a replay is normal");
		await this._SettleAsync(seeded, "zp-0", new PublishResult.ContentFailure("too long"));
		this._Logger.Entries.Should().BeEmpty("an earlier send that failed takes nothing back");

		await this._SettleAsync(seeded, "zp-1", new PublishResult.TransientFailure("never completed"));

		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		this._Logger.Entries.Should().ContainSingle().Which.Level.Should().Be(LogLevel.Warning);
	}

	[Fact]
	public async Task ItShouldLeaveASettledRowAloneWhenTheSafetyReadRunsOutOfAttempts() {
		var seeded = await this._PublishPendingAsync();
		await this._SettleAsync(
			seeded, "zp-1", new PublishResult.Published("fb-1", "https://facebook.example/fb-1", "zp-1")
		);

		await this._GiveUpAsync(seeded, _ => { });

		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
	}

	// The engine's last step: the hook runs inside its transaction, on the context the read used.
	private async Task _GiveUpAsync(SeededAggregatedPublication seeded, Action<Publication> leave) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		db.ScopeToTenant(seeded.TenantId);
		leave(await db.Publication.SingleAsync(p => p.Id == seeded.Id));
		IJobHandler handler = ActivatorUtilities.CreateInstance<ReadAggregatedPostJobHandler>(scope.ServiceProvider);
		await using var transaction = await db.Database.BeginTransactionAsync();
		await handler.OnTerminalFailureAsync(
			new JobContext {
				JobId = Guid.NewGuid(),
				JobType = PublishingJobs.ReadAggregatedPostV1.JobType,
				Payload = JobJson.Serialize(new ReadAggregatedPostPayload(seeded.Id, "zp-1")),
				Attempts = 3,
				MaxAttempts = 3,
				TenantId = seeded.TenantId,
			},
			CancellationToken.None
		);
		await db.SaveChangesAsync();
		await transaction.CommitAsync();
	}

	private async Task<SeededAggregatedPublication> _PublishPendingAsync() {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Fake.Requests.Clear();
		this._Fake.GetPostResponder = null;
		this._Fake.PostResponder = () => (HttpStatusCode.Created, AggregatedPublicationSpec._PendingPost);
		(await this._RunPublishAsync(seeded)).Should().BeOfType<JobOutcome.Success>();
		return seeded;
	}

	private void _Answer(string json, HttpStatusCode status = HttpStatusCode.OK) {
		this._Fake.GetPostResponder = _ => (status, json);
	}

	private int _Reads() {
		return this._Fake.Requests.Count(request => request.Path.Contains("/posts/", StringComparison.Ordinal));
	}

	private Task<JobOutcome> _RunPublishAsync(SeededAggregatedPublication seeded) {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload { PublicationId = seeded.Id, IdempotencyKey = seeded.IdempotencyKey }
		);
	}

	private Task<JobOutcome> _RunReadAsync(SeededAggregatedPublication seeded) {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(seeded.Id, "zp-1")
		);
	}

	private async Task<AppDbContext> _ScopedDbAsync(SeededAggregatedPublication seeded) {
		var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		db.ScopeToTenant(seeded.TenantId);
		return db;
	}

	private async Task _SettleAsync(SeededAggregatedPublication seeded, string postId, PublishResult result) {
		await using var db = await this._ScopedDbAsync(seeded);
		await new AggregatedPublicationSettler(db, new PublicationStatusTransitionService(db), this._Logger)
			.SettleAsync(seeded.Id, postId, result, CancellationToken.None);
	}

	private async Task<Publication> _RowAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.Id);
	}

	private async Task<List<SubmissionState>> _JournalAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.PublishAttempt.Where(a => a.PublicationId == seeded.Id)
			.Select(a => a.SubmissionState).ToListAsync();
	}

	private async Task<List<double>> _ReadDelaysAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.JobQueue
			.Where(j => j.JobType == PublishingJobs.ReadAggregatedPostV1.JobType && j.TenantId == seeded.TenantId)
			.Select(j => (j.NextAttemptAt - j.CreatedAt).TotalSeconds)
			.ToListAsync();
	}
}
