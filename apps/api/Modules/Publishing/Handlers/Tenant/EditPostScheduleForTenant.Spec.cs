using System.Net;
using System.Net.Http.Headers;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Posts.Audit;
using PublyApp.Api.Modules.Publishing.Audit;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Handlers.Tenant;

// Integration spec for the tenant edit-schedule endpoint (D3 Task 2). The PATCH
// edits the post text and/or replaces the schedule pair (instant + IANA zone) on
// every Scheduled/Paused publication; the WHOLE edit is refused with a plain-words
// 409 while any publication is InProgress.
public sealed class EditPostScheduleForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public EditPostScheduleForTenantSpec(ApiFixture fixture) {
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

	// 09:00 on 2099-12-15 in Europe/Paris winter time is 08:00Z. The wire field
	// carries an ISO INSTANT.
	private const string _WinterInstantJson = "2099-12-15T08:00:00Z";
	private static readonly DateTimeOffset _WinterInstant =
		new(2099, 12, 15, 8, 0, 0, TimeSpan.Zero);
	private const string _ParisZone = "Europe/Paris";

	[Fact]
	public async Task ItShouldPatchTextAndInstantAndRescheduleEveryPublication() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			body = "edited body for the scheduled post",
			scheduledAtLocal = EditPostScheduleForTenantSpec._WinterInstantJson,
			timeZone = EditPostScheduleForTenantSpec._ParisZone,
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var db = this._Fixture.OpenDb();
		var post = await db.Context.Post.AsNoTracking().SingleAsync(
			p => p.Id == Guid.Parse(postId)
		);
		post.Body.Should().Be("edited body for the scheduled post");

		var publications = await (
			from p in db.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId)
				&& p.TenantId == tenantId
				&& !p.IsDeleted
			select p
		).ToListAsync();
		publications.Should().HaveCount(2);
		foreach (var publication in publications) {
			new DateTimeOffset(publication.ScheduledAtUtc).Should().Be(
				EditPostScheduleForTenantSpec._WinterInstant
			);
			publication.ScheduledTimeZone.Should().Be(EditPostScheduleForTenantSpec._ParisZone);
			publication.Status.Should().Be(PublicationStatus.Scheduled);
			publication.LastError.Should().BeNull();
			publication.ExternalRecordId.Should().BeNull();
			publication.ExternalUrl.Should().BeNull();
		}

		var audits = await (
			from entry in db.Context.AuditLog.AsNoTracking()
			where entry.TargetId == Guid.Parse(postId)
				&& (entry.Action == PublishingAuditActions.Publication.Rescheduled
					|| entry.Action == PostAuditActions.Post.Updated)
			select entry.Action
		).ToListAsync();
		audits.Should().Contain(PostAuditActions.Post.Updated);
		audits.Should().Contain(PublishingAuditActions.Publication.Rescheduled);
	}

	// #2887: a new time on a paused row went through an unstamped status save and threw. That still
	// holds for a plainly paused row. A row parked « to be checked » is another case: the earlier send may
	// have reached the provider, the mark and its error warn the person and allow « Mark as published » (the open
	// attempt row is what stops a second send), so the new time leaves it alone (this test used to lock the contrary, a reschedule that erased the mark).
	[Fact]
	public async Task ItShouldLeaveAPublicationToCheckAloneWhenTheTimeChanges() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		await using var db = this._Fixture.OpenDb();
		var sample = await db.Context.Publication.AsNoTracking().FirstAsync(p => p.PostId == Guid.Parse(postId));
		var account = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@edit.p." + Guid.NewGuid().ToString("N")[..5] + ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.Add(account);
		await db.Context.SaveChangesAsync();
		var parked = new Publication {
			TenantId = tenantId,
			PostId = sample.PostId,
			SocialAccountId = account.GetRequiredId(),
			Status = PublicationStatus.Paused,
			FailureCategory = PublicationFailureCategory.NeedsReview,
			FailureReason = PublicationFailureReason.AlreadyMaybePublished,
			ScheduledAtUtc = sample.ScheduledAtUtc,
			ScheduledTimeZone = sample.ScheduledTimeZone,
			IdempotencyKey = "paused-seed",
		};
		db.Context.Publication.Add(parked);
		await db.Context.SaveChangesAsync();
		db.Context.PublishAttempt.Add(new PublishAttempt {
			TenantId = tenantId,
			PublicationId = parked.GetRequiredId(),
			SegmentPosition = 0,
			AttemptNumber = 1,
			Operation = "create_post",
			ContentFingerprint = "fp",
			IdempotencyKey = "paused-seed",
			SubmissionState = SubmissionState.Unknown,
		});
		await db.Context.SaveChangesAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			scheduledAtLocal = EditPostScheduleForTenantSpec._WinterInstantJson,
			timeZone = EditPostScheduleForTenantSpec._ParisZone,
		});
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var verify = this._Fixture.OpenDb();
		var rows = await verify.Context.Publication.AsNoTracking()
			.Where(p => p.PostId == Guid.Parse(postId) && !p.IsDeleted).ToListAsync();
		rows.Should().HaveCount(3);
		rows.Where(p => p.Id != parked.Id).Should().OnlyContain(p => p.Status == PublicationStatus.Scheduled);
		var left = rows.Single(p => p.Id == parked.Id);
		left.Status.Should().Be(PublicationStatus.Paused);
		left.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		left.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		left.ScheduledAtUtc.Should().Be(sample.ScheduledAtUtc);
		(await verify.Context.PublishAttempt.AsNoTracking().SingleAsync(a => a.PublicationId == parked.Id))
			.SubmissionState.Should().Be(SubmissionState.Unknown, "the earlier write is still open");
	}

	// A text edit never touches the rows of the post (only a new time does): the mark stays either way.
	[Fact]
	public async Task ItShouldLeaveAPublicationToCheckAloneWhenOnlyTheTextChanges() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		await using var db = this._Fixture.OpenDb();
		var sample = await db.Context.Publication.AsNoTracking().FirstAsync(p => p.PostId == Guid.Parse(postId));
		var account = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@edit.p." + Guid.NewGuid().ToString("N")[..5] + ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.Add(account);
		await db.Context.SaveChangesAsync();
		var parked = new Publication {
			TenantId = tenantId,
			PostId = sample.PostId,
			SocialAccountId = account.GetRequiredId(),
			Status = PublicationStatus.Paused,
			FailureCategory = PublicationFailureCategory.NeedsReview,
			FailureReason = PublicationFailureReason.AlreadyMaybePublished,
			ScheduledAtUtc = sample.ScheduledAtUtc,
			ScheduledTimeZone = sample.ScheduledTimeZone,
			IdempotencyKey = "paused-seed",
		};
		db.Context.Publication.Add(parked);
		await db.Context.SaveChangesAsync();
		db.Context.PublishAttempt.Add(new PublishAttempt {
			TenantId = tenantId,
			PublicationId = parked.GetRequiredId(),
			SegmentPosition = 0,
			AttemptNumber = 1,
			Operation = "create_post",
			ContentFingerprint = "fp",
			IdempotencyKey = "paused-seed",
			SubmissionState = SubmissionState.Unknown,
		});
		await db.Context.SaveChangesAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			body = "text edit next to a publication to check",
		});
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var verify = this._Fixture.OpenDb();
		var rows = await verify.Context.Publication.AsNoTracking()
			.Where(p => p.PostId == Guid.Parse(postId) && !p.IsDeleted).ToListAsync();
		rows.Should().HaveCount(3);
		rows.Where(p => p.Id != parked.Id).Should().OnlyContain(p => p.Status == PublicationStatus.Scheduled);
		var left = rows.Single(p => p.Id == parked.Id);
		left.Status.Should().Be(PublicationStatus.Paused);
		left.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		left.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		left.ScheduledAtUtc.Should().Be(sample.ScheduledAtUtc);
		left.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		(await verify.Context.PublishAttempt.AsNoTracking().SingleAsync(a => a.PublicationId == parked.Id))
			.SubmissionState.Should().Be(SubmissionState.Unknown, "the earlier write is still open");
	}

	[Fact]
	public async Task ItShouldClearLastErrorAndExternalRefsOnReschedule() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		// Give the rows a failed-looking state to prove reschedule cleans them up.
		await using var db = this._Fixture.OpenDb();
		await db.Context.Publication
			.Where(p => p.PostId == Guid.Parse(postId)
				&& p.TenantId == tenantId)
			.ExecuteUpdateAsync(s => s
				.SetProperty(p => p.LastError, "provider said no")
				.SetProperty(
					p => p.ExternalRecordId,
					(string?)"at://stale/record"
				)
				.SetProperty(
					p => p.ExternalUrl,
					(string?)"https://bsky.app/profile/x/post/stale"
				));

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			scheduledAtLocal = EditPostScheduleForTenantSpec._WinterInstantJson,
			timeZone = EditPostScheduleForTenantSpec._ParisZone,
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var verifyDb = this._Fixture.OpenDb();
		var publications = await (
			from p in verifyDb.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId)
				&& p.TenantId == tenantId
				&& !p.IsDeleted
			select p
		).ToListAsync();
		publications.Should().NotBeEmpty();
		publications.Should().OnlyContain(p => p.LastError == null);
		publications.Should().OnlyContain(p => p.ExternalRecordId == null);
		publications.Should().OnlyContain(p => p.ExternalUrl == null);
	}

	[Fact]
	public async Task ItShouldPatchTextOnlyWithoutTouchingTheSchedule() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		await using var beforeDb = this._Fixture.OpenDb();
		var before = await (
			from p in beforeDb.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId) && p.TenantId == tenantId
			select new { p.ScheduledAtUtc, p.ScheduledTimeZone }
		).ToListAsync();
		before.Should().NotBeEmpty();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			body = "text only edit",
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		await using var afterDb = this._Fixture.OpenDb();
		var publications = await (
			from p in afterDb.Context.Publication.AsNoTracking()
			where p.PostId == Guid.Parse(postId) && p.TenantId == tenantId
			select p
		).ToListAsync();
		publications
			.Select(p => new { p.ScheduledAtUtc, p.ScheduledTimeZone })
			.Should().BeEquivalentTo(before);
	}

	[Fact]
	public async Task ItShouldRefuseTheWholeEditWhileAnyPublicationIsInProgress() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		// One row is mid-flight (InProgress): the handler's InProgress gate must
		// refuse the edit. Seeded as a tracked insert (the #1446 guard permits
		// Status on Added rows; only raw/unstamped Status UPDATEs are rejected).
		await using var db = this._Fixture.OpenDb();
		var inProgress = await db.Context.Publication
			.AsNoTracking()
			.Where(p => p.PostId == Guid.Parse(postId)
				&& p.TenantId == tenantId)
			.OrderBy(p => p.Id)
			.FirstAsync();

		// Distinct account so the InProgress row satisfies ux_publications_post_account.
		var inFlightAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@edit.inflight." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.Add(inFlightAccount);
		await db.Context.SaveChangesAsync();

		db.Context.Publication.Add(new Publication {
			TenantId = tenantId,
			PostId = inProgress.PostId,
			SocialAccountId = inFlightAccount.GetRequiredId(),
			Status = PublicationStatus.InProgress,
			ScheduledAtUtc = inProgress.ScheduledAtUtc,
			ScheduledTimeZone = inProgress.ScheduledTimeZone,
			IdempotencyKey = "in-progress-seed",
		});
		await db.Context.SaveChangesAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			body = "should never be applied",
			scheduledAtLocal = EditPostScheduleForTenantSpec._WinterInstantJson,
			timeZone = EditPostScheduleForTenantSpec._ParisZone,
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		var problem =
			await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be("publication-schedule-in-progress");
		problem.Detail.Should().NotBeNullOrWhiteSpace();

		// The refusal covers the TEXT too: nothing may change.
		await using var verifyDb = this._Fixture.OpenDb();
		var post = await verifyDb.Context.Post.AsNoTracking().SingleAsync(
			p => p.Id == Guid.Parse(postId)
		);
		post.Body.Should().Be("original scheduled body");
	}

	[Fact]
	public async Task ItShouldReturn422WhenTimeZoneIsUnknown() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			scheduledAtLocal = EditPostScheduleForTenantSpec._WinterInstantJson,
			timeZone = "Mars/Olympus_Mons",
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var problem =
			await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
		Assert.NotNull(problem);
		// Validator-originated keys carry the C# property name (shared
		// ReqBodyValidationFilter behavior); service-originated keys are camelCase.
		problem.Errors.Should().ContainKey("TimeZone");
	}

	[Fact]
	public async Task ItShouldReturn422WhenInstantIsInThePastBeyondDrift() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			scheduledAtLocal = "2001-01-01T12:00:00Z",
			timeZone = EditPostScheduleForTenantSpec._ParisZone,
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var body = await response.Content.ReadAsStringAsync();
		body.Should().Contain("scheduledAtLocal");
		body.Should().Contain("schedule-date-in-past");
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
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(userToken)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { body = "no permission" });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldReturn404ForUnknownAndCrossTenantPostIds() {
		var (acmeTenantId, acmeToken, postId) =
			await this._SeedScheduledPostAsync();
		var (_, techStartId) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.TechStartName);

		using var unknownRequest =
			new HttpRequestMessage(
				HttpMethod.Patch,
				EditPostScheduleForTenantSpec._ScheduleUrl(Guid.NewGuid().ToString())
			)
				.WithSessionToken(acmeToken)
				.WithTenantId(acmeTenantId);
		unknownRequest.Content = JsonContent.Create(new { body = "x" });
		using var unknownResponse = await this._Http.SendAsync(unknownRequest);
		unknownResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);

		var techStartToken = await this._AuthClient.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);
		using var foreignRequest =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(techStartToken)
				.WithTenantId(techStartId);
		foreignRequest.Content = JsonContent.Create(new { body = "x" });
		using var foreignResponse = await this._Http.SendAsync(foreignRequest);
		foreignResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task ItShouldReturn422AndKeepTheBodyWhenTheEditExceedsTheProviderLimit() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { body = new string('a', 301) });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		using var problem = System.Text.Json.JsonDocument.Parse(
			await response.Content.ReadAsStringAsync()
		);
		problem.RootElement.GetProperty("translationKey").GetString()
			.Should().Be("publish-content-too-long");
		problem.RootElement.GetProperty("actual").GetInt32().Should().Be(301);

		await using var db = this._Fixture.OpenDb();
		var post = await db.Context.Post.AsNoTracking().SingleAsync(p => p.Id == Guid.Parse(postId));
		post.Body.Length.Should().BeLessThan(301, "the over-limit edit was not saved");
	}

	[Fact]
	public async Task ItShouldReturn400WhenNoFieldsAreProvided() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldReturn422WhenTheSubmittedBodyIsBlank() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { body = "   " });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	// #2184: the edit endpoint cannot deselect a destination, so a disabled provider must not
	// block editing the shared text; dispatch refuses the send later.
	[Fact]
	public async Task ItShouldStillEditAPostWhoseProviderTheOperatorDisabled() {
		var (tenantId, token, postId) = await this._SeedScheduledPostAsync();
		var factory = this._Fixture.Factory.WithWebHostBuilder(builder => builder.ConfigureServices(
			services => services.AddSingleton<PublyApp.Api.Modules.SocialAccounts.Services.IProviderAvailability>(
				new BlueskyOff()
			)
		));
		var http = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions {
			HandleCookies = false,
		});

		using var request =
			new HttpRequestMessage(HttpMethod.Patch, EditPostScheduleForTenantSpec._ScheduleUrl(postId))
				.WithSessionToken(token)
				.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { body = "edited while the provider is off" });
		using var response = await http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private sealed class BlueskyOff : PublyApp.Api.Modules.SocialAccounts.Services.IProviderAvailability {
		public bool IsEnabled(SocialProvider provider) {
			return provider != SocialProvider.Bluesky;
		}
	}

	private async Task<(Guid TenantId, string Token, string PostId)>
	_SeedScheduledPostAsync() {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var postId = await this._CreateScheduledPostAsync(tenantId);
		return (tenantId, token, postId);
	}

	/// <summary>
	/// Seeds an Acme post bound to two Scheduled publications (future instants) and
	/// returns the persisted post id as a string for URL building.
	/// </summary>
	private async Task<string> _CreateScheduledPostAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();

		var author = await db.Context.User.AsNoTracking().SingleAsync(
			u => u.Email == TestConstants.AcmeAdminEmail
		);

		var post = new Modules.Posts.Entities.Post {
			TenantId = tenantId,
			Body = "original scheduled body",
			CreatedByUserId = author.GetRequiredId(),
		};
		db.Context.Post.Add(post);
		var firstAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@edit.a." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		var secondAccount = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = "did:plc:" + Guid.NewGuid().ToString("N"),
			DisplayHandle = "@edit.b." + Guid.NewGuid().ToString("N")[..5]
				+ ".bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Context.SocialAccount.AddRange(firstAccount, secondAccount);
		await db.Context.SaveChangesAsync();

		var accounts = new[] { firstAccount, secondAccount };
		foreach (var account in accounts) {
			db.Context.Publication.Add(new Publication {
				TenantId = tenantId,
				PostId = post.GetRequiredId(),
				SocialAccountId = account.GetRequiredId(),
				Status = PublicationStatus.Scheduled,
				ScheduledAtUtc = DateTime.UtcNow.AddDays(30),
				ScheduledTimeZone = EditPostScheduleForTenantSpec._ParisZone,
				IdempotencyKey = "pending",
			});
		}
		await db.Context.SaveChangesAsync();

		return post.GetRequiredId().ToString();
	}

}
