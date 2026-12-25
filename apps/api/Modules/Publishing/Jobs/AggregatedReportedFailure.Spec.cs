using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Publishing.Audit;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Jobs;

// The aggregator reports a failure that does not prove the post is offline: the member looks at
// the page and decides, through the real endpoints.
public sealed class AggregatedReportedFailureSpec : IClassFixture<ApiFixture> {
	private const string _Processing =
		"""{"post":{"_id":"zp-1","status":"publishing","platforms":[{"status":"processing"}]}}""";
	private const string _Retry = "retry";
	private const string _MarkPublished = "mark-published";

	private readonly ApiFixture _Fixture;
	private readonly TestAuthClient _AuthClient;

	public AggregatedReportedFailureSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._AuthClient = new TestAuthClient(fixture.HttpClient);
		this._Fake.GetPostResponder = null;
	}

	private FakeAggregatorServer _Fake {
		get { return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>(); }
	}

	[Theory]
	[InlineData("platform_rate_limit", 1)]
	[InlineData("user_abuse", 1)]
	[InlineData("platform_error", 1)]
	[InlineData("system_error", 3)]
	[InlineData("unknown", 1)]
	[InlineData("something_new", 1)]
	public async Task ItShouldAskTheMemberAndSendNothingByItself(string category, int attempts) {
		var seeded = await this._ReportedAsync(category, attempts);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(PublicationStatus.Paused);
		row.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		row.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		row.LastError.Should().Be("Zernio could not publish the post: Slow down, page.");
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			(await db.SocialAccount.SingleAsync(a => a.Id == seeded.AccountId)).Status.Should().Be(SocialAccountStatus.Active);
		}

		// The queue may deliver the same job twice.
		await this._RunAsync(seeded);
		(await this._RowAsync(seeded)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		this._KeysOf(seeded).Should().ContainSingle();
	}

	[Theory]
	[InlineData("platform_rate_limit", "aggregator_failure.rate_limit")]
	[InlineData("user_abuse", "aggregator_failure.spam")]
	[InlineData("platform_error", "aggregator_failure.platform_error")]
	[InlineData("system_error", "aggregator_failure.system_error")]
	[InlineData("unknown", "aggregator_failure.no_reason")]
	public async Task ItShouldStoreAKeyWhenThePlatformGivesNoMessage(string category, string key) {
		var seeded = await this._ReportedAsync(category, message: null);

		(await this._RowAsync(seeded)).LastError.Should().Be(key);
	}

	// Rows stored before the keys existed still read as a key; nothing is rewritten.
	[Theory]
	[InlineData("Zernio could not publish the post: the network limits how often this account can post", "aggregator_failure.rate_limit")]
	[InlineData("Zernio could not publish the post: it gave no reason", "aggregator_failure.no_reason")]
	[InlineData("Zernio could not publish the post: Slow down, page.", "Zernio could not publish the post: Slow down, page.")]
	public void ItShouldReadAStoredEnglishReasonAsItsKey(string stored, string shown) {
		PublicationFailureCategoryWire.CauseOrNull(stored).Should().Be(shown);
	}

	// A refusal after several tries: an earlier write with an unknown result may be online.
	[Theory]
	[InlineData("user_content", SubmissionState.Unknown, true)]
	[InlineData("user_content", SubmissionState.NotSent, true)]
	[InlineData("quota_exhausted", SubmissionState.Unknown, true)]
	[InlineData("quota_exhausted", SubmissionState.NotSent, true)]
	[InlineData("user_content", SubmissionState.Rejected, false)]
	[InlineData("quota_exhausted", SubmissionState.Rejected, false)]
	[InlineData("user_content", SubmissionState.Superseded, false)]
	[InlineData("user_content", null, false)]
	[InlineData("quota_exhausted", null, false)]
	public async Task ItShouldWarnOnARefusalOnlyWhenAnEarlierTryIsUnknown(
		string category, SubmissionState? earlier, bool warns
	) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Fake.PostResponder = () => (HttpStatusCode.Created, AggregatedReportedFailureSpec._Processing);
		await this._RunAsync(seeded);
		if (earlier is { } state) {
			await this._AddEarlierAttemptAsync(seeded, state);
		}

		this._Fake.GetPostResponder = _ => (HttpStatusCode.OK, AggregatedReportedFailureSpec._Failed(category, attempts: 2));
		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(seeded.Id, "zp-1")
		);

		var row = await this._RowAsync(seeded);
		row.Status.Should().Be(warns ? PublicationStatus.Paused : PublicationStatus.Failed);
		row.FailureCategory.Should().Be(
			warns ? PublicationFailureCategory.NeedsReview
				: category == "user_content" ? PublicationFailureCategory.FixContent
				: PublicationFailureCategory.RetryLater
		);
		(row.FailureReason == PublicationFailureReason.AlreadyMaybePublished).Should().Be(warns);
	}

	private async Task _AddEarlierAttemptAsync(SeededAggregatedPublication seeded, SubmissionState state) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var newest = await db.PublishAttempt.SingleAsync(attempt => attempt.PublicationId == seeded.Id);
		db.PublishAttempt.Add(new PublishAttempt {
			TenantId = seeded.TenantId,
			PublicationId = seeded.Id,
			SegmentPosition = 0,
			AttemptNumber = 0,
			Operation = "create_post",
			ContentFingerprint = newest.ContentFingerprint,
			IdempotencyKey = newest.IdempotencyKey,
			SubmissionState = state,
		});
		await db.SaveChangesAsync();
		// The insert stamps its own time: move the row before the one the aggregator answers about.
		await db.PublishAttempt
			.Where(attempt => attempt.PublicationId == seeded.Id && attempt.Id != newest.Id)
			.ExecuteUpdateAsync(set => set.SetProperty(attempt => attempt.CreatedAt, newest.CreatedAt.AddMinutes(-10)));
	}

	[Theory]
	[InlineData("platform_rate_limit")]
	[InlineData("user_abuse")]
	[InlineData("platform_error")]
	[InlineData("system_error")]
	[InlineData("unknown")]
	public async Task ItShouldSendAgainUnderANewKeyOnceTheMemberAsksForIt(string category) {
		var seeded = await this._ReportedAsync(category);
		var (token, userId) = await this._MemberAsync(seeded);

		(await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._Retry)).Should().Be(HttpStatusCode.OK);
		this._Fake.PostResponder = null;
		await this._RunAsync(seeded);

		this._KeysOf(seeded).Should().HaveCount(2).And.OnlyHaveUniqueItems();
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		(await this._AuditsAsync(seeded)).Should().Equal((userId, PublishingAuditActions.Publication.Retried));
	}

	[Fact]
	public async Task ItShouldSendNothingMoreWhenTheMemberSaysItIsPublished() {
		var seeded = await this._ReportedAsync("platform_error");
		var (token, userId) = await this._MemberAsync(seeded);

		(await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._MarkPublished)).Should().Be(HttpStatusCode.OK);
		(await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._Retry)).Should().Be(HttpStatusCode.Conflict);
		await this._RunAsync(seeded);

		this._KeysOf(seeded).Should().ContainSingle();
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		(await this._AuditsAsync(seeded)).Should().Equal((userId, PublishingAuditActions.Publication.MarkedPublished));
	}

	[Theory]
	[InlineData(AggregatedReportedFailureSpec._Retry)]
	[InlineData(AggregatedReportedFailureSpec._MarkPublished)]
	public async Task ItShouldTakeOneChoiceWhenTwoMembersAnswerAtOnce(string other) {
		var seeded = await this._ReportedAsync("platform_rate_limit");
		var (first, _) = await this._MemberAsync(seeded);
		var (second, _) = await this._MemberAsync(seeded);

		var answers = await Task.WhenAll(
			this._ChooseAsync(seeded, first, AggregatedReportedFailureSpec._Retry),
			this._ChooseAsync(seeded, second, other),
			this._ChooseAsync(seeded, second, AggregatedReportedFailureSpec._Retry)
		);
		this._Fake.PostResponder = null;
		await this._RunAsync(seeded);
		await this._RunAsync(seeded);

		answers.Count(status => status == HttpStatusCode.OK).Should().Be(1);
		answers.Count(status => status == HttpStatusCode.Conflict).Should().Be(2);
		this._KeysOf(seeded).Count.Should().BeLessThanOrEqualTo(2, "the first send and at most one more");
		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Published);
		(await this._AuditsAsync(seeded)).Should().ContainSingle();
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWhoMayNotPublish() {
		var seeded = await this._ReportedAsync("platform_error");
		var (token, _) = await this._MemberAsync(seeded, AppPermissions.Tenant.Posts.VIEW.Key);

		(await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._Retry)).Should().Be(HttpStatusCode.Forbidden);
		(await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._MarkPublished)).Should().Be(HttpStatusCode.Forbidden);

		(await this._RowAsync(seeded)).Status.Should().Be(PublicationStatus.Paused);
		(await this._AuditsAsync(seeded)).Should().BeEmpty();
	}

	// A new time is not an answer to "is it online?".
	[Fact]
	public async Task ItShouldAskAgainInsteadOfSendingWhenOnlyTheTimeChanged() {
		var seeded = await this._ReportedAsync("platform_error");
		await using (var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture)) {
			await new PublicationStatusTransitionService(db).RescheduleToNowAsync(
				new ReschedulePublicationToNowArgs(seeded.Id, seeded.TenantId), CancellationToken.None
			);
		}

		await this._RunAsync(seeded);

		this._KeysOf(seeded).Should().ContainSingle();
		(await this._RowAsync(seeded)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	// Reported by the safety read. Without a final status the aggregator may still send the post.
	[Theory]
	[InlineData("platform_rate_limit", "failed", true)]
	[InlineData("user_abuse", "failed", true)]
	[InlineData("platform_error", "failed", true)]
	[InlineData("system_error", "failed", true)]
	[InlineData("unknown", "failed", true)]
	[InlineData("platform_error", "scheduled", false)]
	public async Task ItShouldAskTheMemberWhenTheFailureIsReportedLater(string category, string postStatus, bool newKey) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Fake.PostResponder = () => (HttpStatusCode.Created, AggregatedReportedFailureSpec._Processing);
		await this._RunAsync(seeded);
		this._Fake.GetPostResponder = _ => (HttpStatusCode.OK, AggregatedReportedFailureSpec._Failed(category, postStatus: postStatus));

		await AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.ReadAggregatedPostV1.JobType,
			new ReadAggregatedPostPayload(seeded.Id, "zp-1")
		);
		(await this._RowAsync(seeded)).FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		var (token, _) = await this._MemberAsync(seeded);
		await this._ChooseAsync(seeded, token, AggregatedReportedFailureSpec._Retry);
		await this._RunAsync(seeded);

		var keys = this._KeysOf(seeded);
		keys.Should().HaveCount(2);
		(keys[1] != keys[0]).Should().Be(newKey);
	}

	private async Task<SeededAggregatedPublication> _ReportedAsync(
		string category, int attempts = 1, string? message = "Slow down, page."
	) {
		var seeded = await AggregatedPublicationSeed.CreateAsync(this._Fixture);
		this._Fake.PostResponder = () => (
			HttpStatusCode.MultiStatus, AggregatedReportedFailureSpec._Failed(category, attempts, message)
		);
		await this._RunAsync(seeded);
		return seeded;
	}

	private static string _Failed(
		string category, int attempts = 1, string? message = null, string postStatus = "failed"
	) {
		return System.Text.Json.JsonSerializer.Serialize(new {
			post = new {
				_id = "zp-1",
				status = postStatus,
				platforms = new[] {
					new { status = "failed", errorCategory = category, errorMessage = message, publishAttempts = attempts },
				},
			},
		});
	}

	private Task _RunAsync(SeededAggregatedPublication seeded) {
		return AggregatedPublicationSeed.RunJobAsync(
			this._Fixture,
			seeded.TenantId,
			PublishingJobs.PublishPublicationV1.JobType,
			new PublishPublicationPayload { PublicationId = seeded.Id, IdempotencyKey = seeded.IdempotencyKey }
		);
	}

	private List<string?> _KeysOf(SeededAggregatedPublication seeded) {
		return this._Fake.Posts
			.Where(post => post.Body.Contains(seeded.Id.ToString(), StringComparison.Ordinal))
			.Select(post => post.IdempotencyKey)
			.ToList();
	}

	private async Task<(string Token, Guid UserId)> _MemberAsync(
		SeededAggregatedPublication seeded, params string[] permissions
	) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture,
			seeded.TenantId,
			permissions.Length > 0
				? permissions
				: [AppPermissions.Tenant.Posts.PUBLISH.Key, AppPermissions.Tenant.SocialAccounts.PUBLISH.Key]
		);
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var user = await db.User.SingleAsync(candidate => candidate.Email == email);
		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), user.GetRequiredId());
	}

	private async Task<HttpStatusCode> _ChooseAsync(SeededAggregatedPublication seeded, string token, string choice) {
		using var request = new HttpRequestMessage(HttpMethod.Post, $"/posts/publications/{seeded.Id}/{choice}")
			.WithSessionToken(token)
			.WithTenantId(seeded.TenantId);
		using var response = await this._Fixture.HttpClient.SendAsync(request);
		return response.StatusCode;
	}

	private async Task<List<(Guid?, string)>> _AuditsAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var rows = await db.AuditLog.AsNoTracking().Where(entry => entry.TargetId == seeded.Id).ToListAsync();
		return rows.Select(entry => ((Guid?)entry.UserId, entry.Action)).ToList();
	}

	private async Task<Publication> _RowAsync(SeededAggregatedPublication seeded) {
		await using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await db.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.Id);
	}
}
