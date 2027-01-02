using System.Net;
using System.Net.Http.Headers;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Publishing.Audit;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Handlers.Tenant;

// Integration spec for the tenant cancel-schedule endpoint (D3 Task 3). Cancel
// hard-deletes ONLY Scheduled publications (SQL DELETE); InProgress/Paused/
// Published rows are kept, and a post left without any publication derives back
// to Draft.
public sealed class CancelPostScheduleForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public CancelPostScheduleForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
		this._Http.DefaultRequestHeaders.Accept.Clear();
		this._Http.DefaultRequestHeaders.Accept.Add(
			new MediaTypeWithQualityHeaderValue("application/json")
		);
	}

	private static string _ScheduleUrl(string postId) {
		return $"/posts/{postId}/schedule";
	}

	private const string _ParisZone = "Europe/Paris";

	[Fact]
	public async Task ItShouldDeleteScheduledPublicationsAndReturnToDraft() {
		var (tenantId, token, postId, publicationIds) =
			await this._SeedScheduledPostWithIdsAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var payload =
			await response.Content.ReadFromJsonAsync<ApiResponse>();
		Assert.NotNull(payload);
		payload.Key.Should().Be("post-schedule-cancelled-success");

		await using var db = this._Fixture.OpenDb();

		var remaining = await (
			from p in db.Context.Publication.IgnoreQueryFilters().AsNoTracking()
			where p.PostId == Guid.Parse(postId)
			select p
		).ToListAsync();
		remaining.Should().BeEmpty(
			"cancel is a hard DELETE: even soft-deleted rows must not remain"
		);

		// No publication left -> the post derives back to Draft.
		PostStatusDerivation.Derive(remaining)
			.Should().Be(DerivedPostStatus.Draft);

		var audits = await (
			from entry in db.Context.AuditLog.AsNoTracking()
			where entry.TargetId == Guid.Parse(postId)
				&& entry.Action == PublishingAuditActions.Publication.Schedule.Cancelled
			select entry.Details
		).ToListAsync();
		audits.Should().ContainSingle();
		audits.Single().Should().Contain("2");

		_ = publicationIds; // ids asserted indirectly by the empty-table check
	}

	[Fact]
	public async Task ItShouldReturnNoopWhenNothingIsScheduled() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		await using var setupDb = this._Fixture.OpenDb();
		await setupDb.Context.Publication
			.Where(p => p.PostId == Guid.Parse(postId))
			.ExecuteDeleteAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var payload =
			await response.Content.ReadFromJsonAsync<ApiResponse>();
		Assert.NotNull(payload);
		payload.Key.Should().Be("post-schedule-cancel-noop");
	}

	[Fact]
	public async Task ItShouldKeepNonScheduledRowsAndStateTheKeptCount() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		// One row is mid-flight (InProgress): cancel keeps it and deletes the
		// Scheduled siblings. Seeded as a tracked insert (the #1446 guard permits
		// Status on Added rows; only raw/unstamped Status UPDATEs are rejected).
		await using var db = this._Fixture.OpenDb();
		var sample = await db.Context.Publication
			.AsNoTracking()
			.Where(p => p.PostId == Guid.Parse(postId)
				&& p.TenantId == tenantId)
			.OrderBy(p => p.Id)
			.FirstAsync();

		// Distinct account so the InProgress row satisfies ux_publications_post_account.
		var inFlightAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@cancel.inflight." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.Add(inFlightAccount);
		await db.Context.SaveChangesAsync();

		db.Context.Publication.Add(new Publication {
			TenantId = tenantId,
			PostId = sample.PostId,
			SocialAccountId = inFlightAccount.GetRequiredId(),
			Status = PublicationStatus.InProgress,
			ScheduledAtUtc = sample.ScheduledAtUtc,
			ScheduledTimeZone = sample.ScheduledTimeZone,
			IdempotencyKey = "in-progress-seed",
		});
		await db.Context.SaveChangesAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var payload =
			await response.Content.ReadFromJsonAsync<ApiResponse>();
		Assert.NotNull(payload);
		payload.Message.Should().Contain("1");
		payload.Message.Should().ContainAny("kept", "still", "not");

		await using var verifyDb = this._Fixture.OpenDb();
		var remaining = await (
			from p in verifyDb.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId) && !p.IsDeleted
			select p
		).ToListAsync();
		remaining.Should().ContainSingle();
		remaining.Single().Status.Should().Be(PublicationStatus.InProgress);
	}

	// A scheduled row that replaces a failed one (same post and account, created later) is
	// soft-deleted, not removed: a soft-deleted newer row still supersedes the older failure
	// (PostStatusDerivation), so cancelling does not bring the old failure back and the post
	// really goes back to Draft.
	[Fact]
	public async Task ItShouldNotBringBackAFailureThatTheCancelledRowReplaced() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		var postGuid = Guid.Parse(postId);

		await using (var seedDb = this._Fixture.OpenDb()) {
			var scheduled = await seedDb.Context.Publication.AsNoTracking()
				.Where(p => p.PostId == postGuid)
				.OrderBy(p => p.Id)
				.FirstAsync();
			seedDb.Context.Publication.Add(new Publication {
				TenantId = tenantId,
				PostId = postGuid,
				SocialAccountId = scheduled.SocialAccountId,
				Status = PublicationStatus.Failed,
				ScheduledAtUtc = scheduled.ScheduledAtUtc.AddDays(-1),
				ScheduledTimeZone = CancelPostScheduleForTenantSpec._ParisZone,
				IdempotencyKey = "old-failure",
			});
			await seedDb.Context.SaveChangesAsync();
			// CreatedAt is stamped on insert: move the failure back in time afterwards.
			_ = await seedDb.Context.Publication
				.Where(p => p.PostId == postGuid && p.Status == PublicationStatus.Failed)
				.ExecuteUpdateAsync(setters => setters.SetProperty(
					p => p.CreatedAt, DateTime.UtcNow.AddDays(-2)
				));
		}

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { });
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var db = this._Fixture.OpenDb();
		var rows = await db.Context.Publication.IgnoreQueryFilters().AsNoTracking()
			.Where(p => p.PostId == postGuid)
			.ToListAsync();
		PostStatusDerivation.Summarize(rows).Status.Should().Be(
			DerivedPostStatus.Draft,
			"the old failure is still replaced by the cancelled row"
		);

		using var listRequest = new HttpRequestMessage(HttpMethod.Get, $"/posts/{postId}/publications")
			.WithSessionToken(token)
			.WithTenantId(tenantId);
		using var list = await this._Http.SendAsync(listRequest);
		var doc = await System.Text.Json.JsonDocument.ParseAsync(await list.Content.ReadAsStreamAsync());
		doc.RootElement.GetProperty("data").GetArrayLength().Should().Be(
			0,
			"the failure the cancelled row replaced must not come back in the post's list"
		);
	}

	// #2886: a scheduled row whose write may already be online is parked for review, not
	// deleted, so publishing the same post again cannot send it to that account twice.
	[Fact]
	public async Task ItShouldKeepAScheduledRowWithAnUnresolvedWriteInReviewAndRefuseAFreshPublish() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		var postGuid = Guid.Parse(postId);
		await using var db = this._Fixture.OpenDb();
		var rows = await db.Context.Publication.Where(p => p.PostId == postGuid).OrderBy(p => p.Id).ToListAsync();
		var unresolved = rows[0];
		db.Context.PublishAttempt.Add(new PublishAttempt {
			TenantId = tenantId,
			PublicationId = unresolved.GetRequiredId(),
			SegmentPosition = 0,
			AttemptNumber = 1,
			Operation = "create_post",
			ContentFingerprint = "fp",
			IdempotencyKey = unresolved.IdempotencyKey,
			SubmissionState = SubmissionState.Unknown,
		});
		await db.Context.SaveChangesAsync();

		using var cancel = new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
			.WithSessionToken(token).WithTenantId(tenantId);
		cancel.Content = JsonContent.Create(new { });
		using var cancelled = await this._Http.SendAsync(cancel);
		cancelled.StatusCode.Should().Be(HttpStatusCode.OK);
		(await cancelled.Content.ReadFromJsonAsync<ApiResponse>())
			.Should().NotBeNull().And.Subject.As<ApiResponse>().Key
			.Should().Be("post-schedule-cancel-kept-for-review", "the answer must not say back in drafts");

		await using var verify = this._Fixture.OpenDb();
		var left = await verify.Context.Publication.AsNoTracking()
			.Where(p => p.PostId == postGuid && !p.IsDeleted).ToListAsync();
		var kept = left.Should().ContainSingle("the other, clean row is cancelled as usual").Which;
		kept.Id.Should().Be(unresolved.Id);
		kept.Status.Should().Be(PublicationStatus.Paused);
		kept.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		kept.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		(await verify.Context.PublishAttempt.AsNoTracking().CountAsync(a => a.PublicationId == unresolved.Id))
			.Should().Be(1, "the trace of the write survives the cancel");

		using var publish = new HttpRequestMessage(HttpMethod.Post, $"/posts/{postId}/publish-now")
			.WithSessionToken(token).WithTenantId(tenantId);
		publish.Content = JsonContent.Create(new { accountIds = new[] { unresolved.SocialAccountId } });
		using var again = await this._Http.SendAsync(publish);
		again.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task ItShouldAuditACancelThatOnlyParksAndSayItIsKeptForReview() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		var postGuid = Guid.Parse(postId);
		await using var db = this._Fixture.OpenDb();
		var rows = await db.Context.Publication.Where(p => p.PostId == postGuid).ToListAsync();
		foreach (var row in rows) {
			db.Context.PublishAttempt.Add(new PublishAttempt {
				TenantId = tenantId,
				PublicationId = row.GetRequiredId(),
				SegmentPosition = 0,
				AttemptNumber = 1,
				Operation = "create_post",
				ContentFingerprint = "fp",
				IdempotencyKey = row.IdempotencyKey,
				SubmissionState = SubmissionState.NotSent,
			});
		}

		await db.Context.SaveChangesAsync();

		using var cancel = new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
			.WithSessionToken(token).WithTenantId(tenantId);
		cancel.Content = JsonContent.Create(new { });
		using var response = await this._Http.SendAsync(cancel);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await response.Content.ReadFromJsonAsync<ApiResponse>())
			.Should().NotBeNull().And.Subject.As<ApiResponse>().Key.Should().Be("post-schedule-cancel-kept-for-review");

		await using var verify = this._Fixture.OpenDb();
		(await verify.Context.Publication.AsNoTracking().Where(p => p.PostId == postGuid && !p.IsDeleted).ToListAsync())
			.Should().HaveCount(2).And.OnlyContain(p => p.Status == PublicationStatus.Paused);
		(await verify.Context.AuditLog.AsNoTracking().CountAsync(entry => entry.TargetId == postGuid
			&& entry.Action == PublishingAuditActions.Publication.Schedule.Cancelled))
			.Should().Be(1, "a cancel that only parks leaves a trace");
	}

	[Fact]
	public async Task ItShouldReturn403WithoutPostsPublishPermission() {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var postId = await this._CreateScheduledPostAsync(tenantId);

		var userToken = await this._AuthClient.LoginAsync(
			TestConstants.AcmeUserEmail,
			TestConstants.SeedPassword
		);

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(userToken)
				.WithTenantId(tenantId);

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldReturn400WhenPostIdIsMalformed() {
		var (tenantId, token, _) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl("not-a-guid"))
				.WithSessionToken(token)
				.WithTenantId(tenantId);

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldReturn404ForUnknownAndCrossTenantPostIds() {
		var (acmeTenantId, acmeToken, postId) =
			await this._SeedScheduledPostAsync();
		var (_, techStartId) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.TechStartName);

		using var unknownRequest =
			new HttpRequestMessage(
				HttpMethod.Delete,
				CancelPostScheduleForTenantSpec._ScheduleUrl(Guid.NewGuid().ToString())
			)
				.WithSessionToken(acmeToken)
				.WithTenantId(acmeTenantId);
		using var unknownResponse = await this._Http.SendAsync(unknownRequest);
		unknownResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);

		var techStartToken = await this._AuthClient.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);
		using var foreignRequest =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(techStartToken)
				.WithTenantId(techStartId);
		using var foreignResponse = await this._Http.SendAsync(foreignRequest);
		foreignResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task ItShouldReturn404ForSoftDeletedPosts() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		await using var db = this._Fixture.OpenDb();
		await db.Context.Post
			.Where(p => p.Id == Guid.Parse(postId))
			.ExecuteUpdateAsync(s => s
				.SetProperty(p => p.IsDeleted, true)
				.SetProperty(p => p.DeletedAt, DateTime.UtcNow));

		using var request =
			new HttpRequestMessage(HttpMethod.Delete, CancelPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	private async Task<(Guid TenantId, string Token, string PostId)>
	_SeedScheduledPostAsync() {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var postId = await this._CreateScheduledPostAsync(tenantId);
		return (tenantId, token, postId);
	}

	private async Task<
		(Guid TenantId, string Token, string PostId, List<Guid> PublicationIds)>
	_SeedScheduledPostWithIdsAsync() {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var postId = await this._CreateScheduledPostAsync(tenantId);

		await using var db = this._Fixture.OpenDb();
		var publicationIds = await (
			from p in db.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId)
			orderby p.Id
			select p.GetRequiredId()
		).ToListAsync();

		return (tenantId, token, postId, publicationIds);
	}

	/// <summary>
	/// Seeds an Acme post bound to two Scheduled publications (future instants) and
	/// returns the persisted post id plus the two publication ids.
	/// </summary>
	private async Task<string> _CreateScheduledPostAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();

		var author = await db.Context.User.AsNoTracking().SingleAsync(
			u => u.Email == TestConstants.AcmeAdminEmail
		);

		var post = new Modules.Posts.Entities.Post {
			TenantId = tenantId,
			Body = "scheduled body awaiting cancellation",
			CreatedByUserId = author.GetRequiredId(),
		};
		db.Context.Post.Add(post);
		var firstAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@cancel.a." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		var secondAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@cancel.b." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.AddRange(firstAccount, secondAccount);
		await db.Context.SaveChangesAsync();

		foreach (var account in new[] { firstAccount, secondAccount }) {
			db.Context.Publication.Add(new Publication {
				TenantId = tenantId,
				PostId = post.GetRequiredId(),
				SocialAccountId = account.GetRequiredId(),
				Status = PublicationStatus.Scheduled,
				ScheduledAtUtc = DateTime.UtcNow.AddDays(30),
				ScheduledTimeZone = CancelPostScheduleForTenantSpec._ParisZone,
				IdempotencyKey = "pending",
			});
		}
		await db.Context.SaveChangesAsync();

		return post.GetRequiredId().ToString();
	}

}
