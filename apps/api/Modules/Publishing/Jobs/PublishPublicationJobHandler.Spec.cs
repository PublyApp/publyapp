using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Jobs;

// Direct-invocation integration spec (real ephemeral Postgres, faked Bluesky + faked
// session — Bluesky is NEVER contacted). Pins every classified failure kind onto its
// exact domain outcome: Published / Failed(content, no retry) / Paused +
// NeedsReconnect(account) / transient → Retry until the ceiling, then Failed plus the
// terminal-hook account flag. Also pins the trusted enqueue path: derived key,
// in-flight dedup, mismatch rejection.
public sealed class PublishPublicationJobHandlerSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public PublishPublicationJobHandlerSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}


	private sealed record SeededPublication(
		Guid TenantId,
		Guid SocialAccountId,
		Guid PublicationId,
		string IdempotencyKey
	);

	private static async Task<SeededPublication> _SeedAsync(
		AppDbContext db,
		PublicationStatus status,
		PublyApp.Api.Modules.Tenants.Entities.TenantStatus tenantStatus = PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Active,
		bool tenantDeleted = false
	) {
		var tenant = new PublyApp.Api.Modules.Tenants.Entities.Tenant {
			Name = $"pub-job-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = tenantStatus,
			IsDeleted = tenantDeleted,
			MaxUsers = 10,
		};
		var user = new User {
			Email = $"pub-job-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
		};
		db.Tenant.Add(tenant);
		db.User.Add(user);
		await db.SaveChangesAsync();

		var tenantId = tenant.GetRequiredId();
		var userId = user.GetRequiredId();

		var post = new Post {
			TenantId = tenantId,
			Body = "hello from the publish job spec",
			CreatedByUserId = userId,
		};
		var account = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
			DisplayHandle = "@jobspec.bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.Post.Add(post);
		db.SocialAccount.Add(account);
		await db.SaveChangesAsync();

		var publication = new Publication {
			TenantId = tenantId,
			PostId = post.GetRequiredId(),
			SocialAccountId = account.GetRequiredId(),
			Status = status,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = "placeholder",
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();

		// The key derives deterministically from the persisted row id (Epic A §4.1).
		publication.IdempotencyKey =
			PublicationIdempotencyKey.For(publication.GetRequiredId());
		await db.SaveChangesAsync();
		// The worker's context is scoped to the job's tenant; the route-snapshot lookup
		// now refuses to run unscoped (RequireTenantScope), so the spec mirrors it.
		db.ScopeToTenant(tenantId);

		return new SeededPublication(
			tenantId,
			account.GetRequiredId(),
			publication.GetRequiredId(),
			publication.IdempotencyKey
		);
	}

	// Turns the seeded Bluesky account into an imported Facebook page on the aggregator
	// route, with the organisation connection a real publish would read.
	private static async Task<AggregatorConnection> _AggregateAsync(
		AppDbContext db,
		SeededPublication seeded
	) {
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Provider = SocialProvider.Facebook;
		account.DeliveryRoute = DeliveryRoute.Aggregator;
		account.AggregatorKind = AggregatorKind.Zernio;
		account.AggregatorAccountId = "z-job-page";
		var connection = new AggregatorConnection {
			TenantId = seeded.TenantId,
			Kind = AggregatorKind.Zernio,
			ProtectedApiKey = "enc-aggregator-key",
			KeyHint = "abcd",
		};
		db.AggregatorConnection.Add(connection);
		await db.SaveChangesAsync();
		return connection;
	}

	private static JobContext _NewContext(
		PublishPublicationPayload payload,
		int attempts = 0,
		int maxAttempts = 3,
		string? lastError = null
	) {
		return new JobContext {
			JobId = Guid.NewGuid(),
			JobType = PublishingJobs.PublishPublicationV1.JobType,
			Payload = JobJson.Serialize(payload),
			Attempts = attempts,
			MaxAttempts = maxAttempts,
			LastError = lastError,
		};
	}

	private static LocalDiskFileStorageAdapter _NewStorage() {
		return new LocalDiskFileStorageAdapter(
			Path.Combine(Path.GetTempPath(), $"publish-job-spec-{Guid.NewGuid():N}")
		);
	}

	private static PublishPublicationJobHandler _NewHandler(
		AppDbContext db,
		ISocialPublishService publishProvider,
		ISocialSessionProvider sessionProvider,
		IFileStorage? storage = null,
		IProviderAvailability? availability = null,
		IAggregatorKeyStore? keyStore = null
	) {
		return new PublishPublicationJobHandler(
			db,
			storage ?? PublishPublicationJobHandlerSpec._NewStorage(),
			publishProvider,
			sessionProvider,
			new PublicationStatusTransitionService(db),
			new PublishAttemptJournal(db),
			availability ?? new AllEnabled(),
			keyStore ?? new RecordingAggregatorKeyStore(),
			new JobEnqueuer(db, new RequestAuthContext())
		);
	}

	// Extra publication on an existing account/tenant, mirroring _SeedAsync's shape.
	private static async Task<Guid> _SeedSiblingAsync(
		AppDbContext db,
		Guid tenantId,
		Guid socialAccountId,
		PublicationStatus status
	) {
		var createdByUserId = await db.Post
			.Where(p => p.TenantId == tenantId)
			.Select(p => p.CreatedByUserId)
			.FirstAsync();
		var post = new Post {
			TenantId = tenantId,
			Body = "sibling body from the publish job spec",
			CreatedByUserId = createdByUserId,
		};
		db.Post.Add(post);
		await db.SaveChangesAsync();

		var publication = new Publication {
			TenantId = tenantId,
			PostId = post.GetRequiredId(),
			SocialAccountId = socialAccountId,
			Status = status,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(2),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = "placeholder",
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();
		publication.IdempotencyKey =
			PublicationIdempotencyKey.For(publication.GetRequiredId());
		await db.SaveChangesAsync();
		return publication.GetRequiredId();
	}

	private static async Task<Guid> _SeedSecondAccountAsync(
		AppDbContext db,
		Guid tenantId
	) {
		var account = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
			DisplayHandle = "@jobspec-second.bsky.social",
			ProtectedCredentials = "enc-spec-blob",
		};
		db.SocialAccount.Add(account);
		await db.SaveChangesAsync();
		return account.GetRequiredId();
	}

	private static async Task<Publication> _FreshPublicationAsync(
		AppDbContext db,
		Guid publicationId
	) {
		var entity = await db.Publication.SingleAsync(p => p.Id == publicationId);
		await db.Entry(entity).ReloadAsync();
		return entity;
	}

	[Fact]
	public async Task ItShouldPublishStampTheAccountLastSuccessAtAndStoreTheRecordLink() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var recordUri = $"at://did:plc:x/app.bsky.feed.post/pub-{seeded.IdempotencyKey}";

		var sessionProvider = FakeSessions.Opened();
		var publishProvider = new FakePublishProvider(
			new PublishResult.Published(recordUri, $"https://bsky.app/profile/x/post/{recordUri}")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, sessionProvider);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		await db.Entry(await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId))
			.ReloadAsync();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.ExternalRecordId.Should().Be(recordUri);
		publication.ExternalUrl.Should().NotBeNullOrEmpty();
		publication.LastError.Should().BeNull();

		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.LastSuccessAt.Should().NotBeNull("a successful publish stamps the account");
	}

	[Theory]
	[InlineData(SocialProvider.Mastodon, SocialPostVisibility.Unlisted)]
	[InlineData(SocialProvider.Mastodon, SocialPostVisibility.Private)]
	[InlineData(SocialProvider.Mastodon, SocialPostVisibility.Public)]
	public async Task ItShouldPublishWithTheDefaultVisibilityOfTheTargetAccount(SocialProvider provider, SocialPostVisibility visibility) {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await db.SocialAccount
			.Where(a => a.Id == seeded.SocialAccountId)
			.ExecuteUpdateAsync(setters => setters
				.SetProperty(a => a.Provider, provider)
				.SetProperty(a => a.DefaultVisibility, visibility));
		var publishProvider = new FakePublishProvider(new PublishResult.Published("1", "https://m.example/@x/1"));
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload { PublicationId = seeded.PublicationId, IdempotencyKey = seeded.IdempotencyKey }
			),
			CancellationToken.None
		);

		var request = publishProvider.Requests.Single();
		request.Provider.Should().Be(provider);
		request.Visibility.Should().Be(visibility);
	}

	[Fact]
	public async Task ItShouldTreatAlreadyExistsAsSuccessWithTheExistingRecordAndNoDuplicate() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);

		// Crash-after-create simulation: the remote record ALREADY exists under the
		// deterministic key (previous attempt created it, then timed out). The retry
		// must adopt THAT record — exactly one remote record, never two.
		var publishProvider = new FakePublishProvider(
			new PublishResult.AlreadyExistsTreatedAsPublished(
				$"at://did:plc:x/app.bsky.feed.post/pub-{seeded.IdempotencyKey}",
				"https://bsky.app/profile/x/post/existing"
			)
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>("already-exists IS success");
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.ExternalRecordId.Should().Contain(seeded.IdempotencyKey);

		publishProvider.RemoteRecords.Should().HaveCount(1, "no duplicate was created");
		publishProvider.Requests.Should().ContainSingle(
			"the deterministic key means one logical delivery attempt chain"
		);
	}

	[Fact]
	public async Task ItShouldNeverDowngradeARevokedAccountToNeedsReconnect() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status = SocialAccountStatus.Revoked;
		await db.SaveChangesAsync();
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, new FakePublishProvider(null), FakeSessions.AccountFailure("no usable stored credential")
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		await db.Entry(account).ReloadAsync();
		account.Status.Should().Be(SocialAccountStatus.Revoked, "a chosen disconnect stays disconnected");
	}

	[Fact]
	public async Task ItShouldPublishARetriedPublicationAsAlreadyExistsWithoutASecondRecord() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var transitions = new PublicationStatusTransitionService(db);
		_ = await transitions.MarkFailedAsync(
			new MarkPublicationFailedArgs(
				seeded.PublicationId,
				seeded.TenantId,
				"timeout",
				PublicationFailureCategory.RetryLater,
				PublicationFailureReason.AttemptsExhausted
			),
			CancellationToken.None
		);

		// Retry keeps the row and its key; the provider already accepted attempt one.
		_ = await transitions.RetryAsync(
			new RetryPublicationArgs(seeded.PublicationId, seeded.TenantId),
			CancellationToken.None
		);
		var publishProvider = new FakePublishProvider(
			new PublishResult.AlreadyExistsTreatedAsPublished(
				$"at://did:plc:x/app.bsky.feed.post/pub-{seeded.IdempotencyKey}",
				"https://bsky.app/profile/x/post/existing"
			)
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.LastError.Should().BeNull("the cause clears once the new attempt starts");
		publication.FailureCategory.Should().BeNull();
		publication.Attempts.Should().Be(1, "the retry reset the counter before the new attempt");
		publishProvider.RemoteRecords.Should().HaveCount(1, "no second record");
		(await db.Publication.CountAsync(p => p.PostId == publication.PostId)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldFailAtDispatchWithoutAProviderCallWhenTheBodyBecameOverLimit() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;
		var post = await db.Post.SingleAsync(p => p.Id == postId);
		post.Body = new string('a', 301);
		await db.SaveChangesAsync();
		var publishProvider = new FakePublishProvider(null);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		publishProvider.Requests.Should().BeEmpty("no provider call for an invalid body");
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Contain("too long", "the cause names the content problem");
		publication.LastError.Should().Contain("301");
		publication.FailureReason.Should().Be(PublicationFailureReason.PostUnpublishable);
	}

	private async Task _SetTenantStatusAsync(Guid tenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus status) {
		await using var other = this._Fixture.OpenDb();
		await other.Context.Tenant
			.Where(t => t.Id == tenantId)
			.ExecuteUpdateAsync(set => set.SetProperty(t => t.Status, status));
	}

	// #1488: suspended -> paused (nothing sent) -> reactivated -> retried -> sent exactly once.
	[Fact]
	public async Task ItShouldSendOnceWhenTheMemberRetriesAfterTheOrganisationIsReactivated() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended);
		var never = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://r", "https://r");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, never, seeded);
		never.Writes.Should().Be(0);
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Active);

		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var retried = await new PublicationStatusTransitionService(retryDb).RetryAsync(
			new RetryPublicationArgs(seeded.PublicationId, seeded.TenantId), CancellationToken.None
		);
		retried.Should().Be(RetryTransitionResult.Retried);
		var sent = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://r", "https://r");
		});
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, sent, seeded);

		outcome.Should().BeOfType<JobOutcome.Success>();
		sent.Writes.Should().Be(1);
		var publication = await retryDb.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
	}

	// #1488: an earlier write whose answer was lost may be online: the suspension parks it for
	// review (no send, no plain pause), and the member can mark it as published.
	[Fact]
	public async Task ItShouldParkForReviewNotPauseWhenAnEarlierWriteIsUnresolvedAndTheOrganisationIsSuspended() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the PDS did not answer in time");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended);

		using var secondDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var second = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://r", "https://r");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(secondDb, second, seeded, attempts: 1);

		second.Writes.Should().Be(0, "nothing is sent for a suspended organisation");
		second.Reconciles.Should().BeEmpty("not even a lookup");
		var publication = await secondDb.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		publication.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		(await new PublicationStatusTransitionService(secondDb).MarkReviewedPublishedAsync(
			new MarkPublicationReviewedPublishedArgs(seeded.PublicationId, seeded.TenantId), CancellationToken.None
		)).Should().Be(ReviewedPublishedResult.Published);
	}

	// #1488: parked as "may be online", then scheduled again, then the organisation is suspended when
	// it comes due: still parked for review (warning and "mark as published" kept), nothing sent.
	[Fact]
	public async Task ItShouldKeepAParkedPostInReviewWhenItIsScheduledAgainAndComesDueDuringASuspension() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded, attempts: 4, maxAttempts: 5);
		using var db2 = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var transitions = new PublicationStatusTransitionService(db2);
		// Scheduled again with the earlier journal row still open (as a resume keeps it).
		(await transitions.MarkScheduledAsync(
			new MarkPublicationScheduledArgs(seeded.PublicationId, seeded.TenantId), CancellationToken.None
		)).Should().BeTrue();
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended);
		var second = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://r", "https://r");
		});

		await PublishPublicationJobHandlerSpec._RunAsync(db2, second, seeded);

		second.Writes.Should().Be(0);
		var row = await db2.Publication.AsNoTracking().SingleAsync(p => p.Id == seeded.PublicationId);
		row.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		row.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		(await transitions.MarkReviewedPublishedAsync(
			new MarkPublicationReviewedPublishedArgs(seeded.PublicationId, seeded.TenantId), CancellationToken.None
		)).Should().Be(ReviewedPublishedResult.Published);
	}

	// #2886 (H2): a single post stores no segment result; a worker killed after the provider
	// answered (journal row Accepted) but before MarkPublished must finish the row, not pause
	// it and not send it again, even when the organisation is suspended before the rerun.
	[Fact]
	public async Task ItShouldFinishASinglePostTheProviderAcceptedWhenTheWorkerDiedBeforeSavingTheResult() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var crashing = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			throw new InvalidOperationException("worker killed");
		});
		await FluentActions.Awaiting(() => PublishPublicationJobHandlerSpec._RunAsync(db, crashing, seeded))
			.Should().ThrowAsync<InvalidOperationException>();
		await db.PublishAttempt.Where(a => a.PublicationId == seeded.PublicationId).ExecuteUpdateAsync(s => s
			.SetProperty(a => a.SubmissionState, SubmissionState.Accepted)
			.SetProperty(a => a.ExternalRecordId, "at://r/0")
			.SetProperty(a => a.ExternalUrl, "https://u/0"));
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended);

		var second = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://x", "https://x");
		});
		using var recoveryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await PublishPublicationJobHandlerSpec._RunAsync(recoveryDb, second, seeded, attempts: 1);

		second.Writes.Should().Be(0);
		var row = await PublishPublicationJobHandlerSpec._ReloadAsync(recoveryDb, seeded.PublicationId);
		row.Status.Should().Be(PublicationStatus.Published);
		row.ExternalRecordId.Should().Be("at://r/0");
	}

	// #1488 (H1): every segment of a thread is already stored when the organisation is suspended:
	// the row is completed, not paused as "not published".
	[Fact]
	public async Task ItShouldCompleteAThreadWhoseSegmentsAreAllStoredWhenTheOrganisationIsSuspended() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two");
		foreach (var position in new[] { 0, 1 }) {
			db.PublicationSegmentResult.Add(new PublicationSegmentResult {
				TenantId = seeded.TenantId,
				PublicationId = seeded.PublicationId,
				SegmentPosition = position,
				ExternalRecordId = $"at://r/{position}",
				ExternalCid = $"cid-{position}",
				ExternalUrl = $"https://u/{position}",
			});
		}

		await db.SaveChangesAsync();
		await this._SetTenantStatusAsync(seeded.TenantId, PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended);
		var provider = new JournalingProvider((_, _, _) => throw new InvalidOperationException("must not send"));

		await PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded, attempts: 1);

		provider.Writes.Should().Be(0);
		(await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId))
			.Status.Should().Be(PublicationStatus.Published);
	}

	// #2886 (D1): the first write is unknown, the resend is refused (token revoked). The refusal says
	// nothing about the first write, which may be online: it stays unresolved, so a new time or a plain
	// retry is looked up before any send (here the lookup can no longer confirm: parked, nothing sent).
	[Theory]
	[InlineData("new time")]
	[InlineData("retry")]
	public async Task ItShouldStillLookUpTheFirstWriteAfterARefusedResendWhenTheMemberReschedulesOrRetries(string route) {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the instance did not answer in time");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		var refused = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.AccountFailure("InvalidToken: the session was revoked");
			},
			new ReconcileResult.SafeToResend()
		);
		using var secondDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await PublishPublicationJobHandlerSpec._RunAsync(secondDb, refused, seeded, attempts: 1);
		(await PublishPublicationJobHandlerSpec._ReloadAsync(secondDb, seeded.PublicationId))
			.Status.Should().Be(PublicationStatus.Paused);
		(await this._AttemptsAsync(seeded.PublicationId)).Select(a => a.SubmissionState)
			.Should().Equal(SubmissionState.Superseded, SubmissionState.Unknown);

		using var memberDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var transitions = new PublicationStatusTransitionService(memberDb);
		if (route == "retry") {
			(await transitions.RetryAsync(
				new RetryPublicationArgs(seeded.PublicationId, seeded.TenantId), CancellationToken.None
			)).Should().Be(RetryTransitionResult.Retried);
		} else {
			(await transitions.RescheduleToFutureAsync(
				new ReschedulePublicationToFutureArgs(
					seeded.PublicationId, seeded.TenantId,
					PublicationSchedule.Create(DateTime.UtcNow.AddDays(1), "Etc/UTC")
				),
				CancellationToken.None
			)).Should().BeTrue();
		}

		var third = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://r", "https://r");
			},
			new ReconcileResult.NeedsReview("the dedupe window has passed")
		);
		await PublishPublicationJobHandlerSpec._RunAsync(memberDb, third, seeded, attempts: 1);

		third.Reconciles.Should().ContainSingle("the first write is looked up");
		third.Writes.Should().Be(0);
		(await PublishPublicationJobHandlerSpec._ReloadAsync(memberDb, seeded.PublicationId))
			.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	// #1488: the organisation may be suspended or deleted between the due scan and the run.
	[Theory]
	[InlineData(PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Suspended, false)]
	[InlineData(PublyApp.Api.Modules.Tenants.Entities.TenantStatus.Active, true)]
	public async Task ItShouldPauseAndSendNothingWhenTheOrganisationIsUnusable(
		PublyApp.Api.Modules.Tenants.Entities.TenantStatus tenantStatus,
		bool tenantDeleted
	) {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(
			db, PublicationStatus.InProgress, tenantStatus, tenantDeleted
		);
		var publishProvider = new FakePublishProvider(new PublishResult.Published("remote-1", "https://example/1"));
		var sessions = FakeSessions.Opened();
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, sessions, null);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureReason.Should().Be(PublicationFailureReason.OrganisationUnusable);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.RetryLater);
		publication.LastError.Should().BeNull("the sentence is the front's, the API stores only the code");
		publishProvider.Requests.Should().BeEmpty("nothing goes out for an unusable organisation");
		sessions.Opens.Should().Be(0, "not even a session is opened");
	}

	// #2184: a disabled provider stops publishing for connected accounts too, with a
	// cause the user can read; nothing reaches the provider.
	[Fact]
	public async Task ItShouldFailWithAClearCauseAndSendNothingWhenTheOperatorDisabledTheProvider() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var publishProvider = new FakePublishProvider(new PublishResult.Published("remote-1", "https://example/1"));
		var sessions = FakeSessions.Opened();
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, sessions, null, new BlueskyDisabled()
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.OperatorDisabled);
		publication.LastError.Should().BeNull("the sentence is the front's, the API stores only the code");
		publication.FailureSegment.Should().BeNull();
		publication.FailureCategory.Should().Be(PublicationFailureCategory.RetryLater);
		publishProvider.Requests.Should().BeEmpty("a disabled provider is never contacted");
		sessions.Opens.Should().Be(0, "not even a session is opened for it");
	}

	// #2739: a network with no native integration is refused at lookup. The account is fine,
	// so it is never flagged; no session is opened and nothing is sent.
	[Fact]
	public async Task ItShouldFailWithProviderNotSupportedAndLeaveTheAccountActiveForANetworkWithNoNativeRoute() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Provider = SocialProvider.Facebook;
		await db.SaveChangesAsync();
		var publishProvider = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published()) {
			Supported = false,
		};
		var sessions = FakeSessions.Opened();
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, sessions);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.ProviderNotSupported);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.Unsupported);
		publication.LastError.Should().BeNull("the sentence is the front's, the API stores only the code");
		publishProvider.Requests.Should().BeEmpty();
		sessions.Opens.Should().Be(0);
		var reloaded = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		await db.Entry(reloaded).ReloadAsync();
		reloaded.Status.Should().Be(SocialAccountStatus.Active, "reconnecting cannot help, the account is fine");
	}

	// The service-level outcome maps the same way, never as an account problem.
	[Fact]
	public async Task ItShouldMapANotSupportedPublishResultToProviderNotSupportedWithoutFlaggingTheAccount() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var publishProvider = new FakePublishProvider(new PublishResult.NotSupported("no native integration"));
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.ProviderNotSupported);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		await db.Entry(account).ReloadAsync();
		account.Status.Should().Be(SocialAccountStatus.Active);
	}

	// The scheduled path: a row still Scheduled at dispatch time goes straight to Failed.
	[Fact]
	public async Task ItShouldFailAScheduledPublicationOfADisabledProviderAtDispatch() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var publishProvider = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, FakeSessions.Opened(), null, new BlueskyDisabled()
		);

		await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.OperatorDisabled);
		publishProvider.Requests.Should().BeEmpty();
	}

	// A thread that already landed two segments keeps saying so in the disabled cause.
	[Fact]
	public async Task ItShouldKeepTheThreadProgressInTheDisabledCause() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = seeded.TenantId,
			PublicationId = seeded.PublicationId,
			SegmentPosition = 0,
			ExternalRecordId = "at://r/0",
			ExternalCid = "cid-0",
			ExternalUrl = "https://u/0",
		});
		await db.SaveChangesAsync();
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, new FakePublishProvider(PublishPublicationJobHandlerSpec._Published()), FakeSessions.Opened(), null, new BlueskyDisabled()
		);

		await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.FailureReason.Should().Be(PublicationFailureReason.OperatorDisabled);
		publication.LastError.Should().BeNull();
		publication.FailureSegment.Should().Be(2);
		publication.FailureSegmentTotal.Should().Be(3);
	}

	[Fact]
	public async Task ItShouldFailWithoutRetryWhenBlueskyRefusesTheContent() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var publishProvider = new FakePublishProvider(
			new PublishResult.ContentFailure("the post body exceeds the 300 grapheme limit")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>(
			"content failure is domain-terminal; the engine deletes instead of retrying"
		);
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Contain(
			"the post body exceeds the 300 grapheme limit",
			"the persisted cause names what went wrong in plain words"
		);
		publication.LastError.Should().NotContain("refused the content", "the sentence is the front's");
		publication.FailureReason.Should().Be(PublicationFailureReason.ContentRefused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.FixContent);

		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().NotBe(SocialAccountStatus.NeedsReconnect);
		account.LastSuccessAt.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldPauseAndFlagNeedsReconnectWhenTheSessionFailsOnTheAccount() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var sessionProvider = FakeSessions.AccountFailure(
			"the app password 'correct-horse-battery' was revoked"
		);
		var publishProvider = new FakePublishProvider(null);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, sessionProvider);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.Reconnect);
		publication.FailureReason.Should().Be(PublicationFailureReason.AccountNeedsReconnect);

		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		account.LastError.Should().NotBeNullOrEmpty();
		account.LastError.Should().NotContain(
			"correct-horse-battery", "secrets never reach the database"
		);
		publishProvider.Requests.Should().BeEmpty(
			"a dead session never reaches the delivery seam"
		);
	}

	[Fact]
	public async Task ItShouldPauseAndFlagNeedsReconnectWhenTheProviderRefusesTheCredential() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var publishProvider = new FakePublishProvider(
			new PublishResult.AccountFailure("InvalidToken: the session was revoked")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Paused);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
	}

	[Fact]
	public async Task ItShouldReturnRetryAndStayInProgressForATransientFailure() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var publishProvider = new FakePublishProvider(
			new PublishResult.TransientFailure("the PDS returned 503 overloaded")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				},
				attempts: 0
			),
			CancellationToken.None
		);

		var retry = outcome.Should().BeOfType<JobOutcome.Retry>().Subject;
		retry.Error.Should().Contain("503");
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.InProgress, "the engine owns the retry");
		publication.Attempts.Should().Be(1);
		publication.LastError.Should().BeNull("no terminal state was reached");
	}

	[Fact]
	public async Task ItShouldFailThePublicationAndFlagTheAccountAfterTheFinalAttempt() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var publishProvider = new FakePublishProvider(
			new PublishResult.TransientFailure("connection reset by peer")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());
		var payload = new PublishPublicationPayload {
			PublicationId = seeded.PublicationId,
			IdempotencyKey = seeded.IdempotencyKey,
		};

		// The engine owns transient retries: each run receives Attempts = number of
		// PRIOR failed runs (ceiling 3) and the transition service bumps the row's
		// Attempts on every MarkInProgress. Simulate the real chain run by run.
		var first = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, attempts: 0), CancellationToken.None
		);
		first.Should().BeOfType<JobOutcome.Retry>("the engine schedules the next run");
		var second = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, attempts: 1), CancellationToken.None
		);
		second.Should().BeOfType<JobOutcome.Retry>();
		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, attempts: 2), CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.PermanentFailure>(
			"an exhausted transient chain leaves the queue toward the DLQ"
		);
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.Attempts.Should().Be(3);
		publication.FailureReason.Should().Be(PublicationFailureReason.AttemptsExhausted);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.RetryLater);

		// The engine invokes the terminal hook INSIDE the DLQ transaction; the account
		// must hear about the exhausted chain while the publication stays Failed.
		await handler.OnTerminalFailureAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, lastError: "connection reset by peer"), CancellationToken.None
		);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		account.LastError.Should().Contain("reconnect the account");
	}

	// Without a snapshot (null) the account's CURRENT aggregated route still keeps the page Active.
	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldNotFlagAnAggregatedAccountWhenATransientChainExhaustsItsAttempts(bool snapshotted) {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Provider = SocialProvider.Facebook;
		account.DeliveryRoute = DeliveryRoute.Aggregator;
		account.AggregatorKind = AggregatorKind.Zernio;
		account.AggregatorAccountId = "z-job-page";
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		publication.DeliveryRoute = snapshotted ? DeliveryRoute.Aggregator : null;
		publication.AggregatorKind = snapshotted ? AggregatorKind.Zernio : null;
		publication.AggregatorConnectionId = snapshotted ? Guid.NewGuid() : null;
		await db.SaveChangesAsync();
		var publishProvider = new FakePublishProvider(
			new PublishResult.TransientFailure("the aggregator returned 429")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, publishProvider, FakeSessions.Opened());
		var payload = new PublishPublicationPayload {
			PublicationId = seeded.PublicationId,
			IdempotencyKey = seeded.IdempotencyKey,
		};

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, attempts: 2), CancellationToken.None
		);
		await handler.OnTerminalFailureAsync(
			PublishPublicationJobHandlerSpec._NewContext(payload, lastError: "429"), CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.PermanentFailure>();
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		var reloaded = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		reloaded.Status.Should().Be(SocialAccountStatus.Active, "the page and its key are fine");
	}

	[Fact]
	public async Task ItShouldWriteTheRouteSnapshotForAnAggregatedAccountBeforeTheWrite() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var provider = new FakePublishProvider(
			PublishPublicationJobHandlerSpec._Published(), beforeWrite: true, keyConnection: connection.GetRequiredId()
		);

		var outcome = await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened())
			.HandleAsync(
				PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
				CancellationToken.None
			);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.DeliveryRoute.Should().Be(DeliveryRoute.Aggregator);
		publication.AggregatorKind.Should().Be(AggregatorKind.Zernio);
		publication.AggregatorConnectionId.Should().Be(connection.GetRequiredId());
		// The snapshot rode the pre-write journal commit: a crash after the POST still
		// leaves the route on the row, which is what reconcile follows.
		(await db.PublishAttempt.CountAsync(attempt => attempt.PublicationId == seeded.PublicationId))
			.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldWriteANativeRouteSnapshotWithoutAggregatorColumns() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var provider = new FakePublishProvider(
			PublishPublicationJobHandlerSpec._Published(), beforeWrite: true
		);

		var outcome = await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened())
			.HandleAsync(
				PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
				CancellationToken.None
			);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.DeliveryRoute.Should().Be(DeliveryRoute.Native);
		publication.AggregatorKind.Should().BeNull();
		publication.AggregatorConnectionId.Should().BeNull("no connection sent this write");
	}

	[Fact]
	public async Task ItShouldPauseForAConnectionFailureWithoutFlippingTheSocialAccount() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var keyStore = new RecordingAggregatorKeyStore();
		var publishProvider = new FakePublishProvider(
			new PublishResult.ConnectionFailure("the aggregator key was rejected", InvalidateKey: true, ProtectedKey: "v1-protected"),
			beforeWrite: true,
			keyConnection: connection.GetRequiredId()
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, FakeSessions.Opened(), keyStore: keyStore
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.Reconnect);
		publication.LastError.Should().Contain("rejected");
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().Be(SocialAccountStatus.Active, "the page and its page token are fine");
		var flag = keyStore.Flags.Should().ContainSingle().Subject;
		flag.Kind.Should().Be(AggregatorKind.Zernio);
		flag.ConnectionId.Should().Be(connection.GetRequiredId());
		flag.ProtectedKey.Should().Be("v1-protected", "only the key version the call used is flagged");
		flag.Cause.Should().Contain("rejected");
	}

	[Fact]
	public async Task ItShouldCancelWhenThePublicationIsMissingOrAlreadyTerminal() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var missingHandler = PublishPublicationJobHandlerSpec._NewHandler(
			db, new FakePublishProvider(null), FakeSessions.Opened()
		);

		var missingId = Guid.NewGuid();
		var missingOutcome = await missingHandler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = missingId,
					IdempotencyKey = PublicationIdempotencyKey.For(missingId),
				}
			),
			CancellationToken.None
		);
		missingOutcome.Should().BeOfType<JobOutcome.Cancelled>().Which.Reason.Should()
			.Be("publication_not_found");

		// At-least-once replay: a rerun after success is a harmless no-op.
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Published);
		var replayHandler = PublishPublicationJobHandlerSpec._NewHandler(
			db,
			new FakePublishProvider(
				new PublishResult.Published("at://did:plc:x/app.bsky.feed.post/rerun", "u")
			),
			FakeSessions.Opened()
		);
		var replayOutcome = await replayHandler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);
		replayOutcome.Should().BeOfType<JobOutcome.Cancelled>().Which.Reason.Should()
			.Be("publication_already_terminal");
	}

	[Fact]
	public async Task ItShouldEnqueueOnlyThroughIJobEnqueuerWithTheDerivedKeyAndDedupInFlight() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var enqueuer = new JobEnqueuer(db, new RequestAuthContext());
		var payload = new PublishPublicationPayload {
			PublicationId = seeded.PublicationId,
			IdempotencyKey = seeded.IdempotencyKey,
		};

		try {
			var jobId = await enqueuer.EnqueueAsync(
				PublishingJobs.PublishPublicationV1,
				payload,
				new EnqueueOptions { IdempotencyKey = seeded.IdempotencyKey }
			);

			jobId.Should().NotBe(Guid.Empty);
			var row = await db.JobQueue.SingleAsync(j => j.JobType ==
				PublishingJobs.PublishPublicationV1JobType);
			row.Payload.Should().Contain(seeded.PublicationId.ToString());
			row.Priority.Should().Be(0);
			row.MaxAttempts.Should()
				.Be(3, "three attempts before the engine dead-letters (brief §5)");

			// Same key while the first is in flight → unique violation (F13 dedup).
			await using var secondContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
			var secondEnqueuer = new JobEnqueuer(secondContext, new RequestAuthContext());
			var act = async () => await secondEnqueuer.EnqueueAsync(
				PublishingJobs.PublishPublicationV1,
				payload,
				new EnqueueOptions { IdempotencyKey = seeded.IdempotencyKey }
			);
			await act.Should().ThrowAsync<DbUpdateException>();

			// A key that does NOT derive from the publication id is refused at enqueue.
			await using var thirdContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
			var thirdEnqueuer = new JobEnqueuer(thirdContext, new RequestAuthContext());
			var forged = async () => await thirdEnqueuer.EnqueueAsync(
				PublishingJobs.PublishPublicationV1,
				payload with { IdempotencyKey = "forged-key" }
			);
			await forged.Should().ThrowAsync<InvalidOperationException>();
		} finally {
			var strays = await db.JobQueue
				.Where(j => j.JobType == PublishingJobs.PublishPublicationV1JobType)
				.ToListAsync();
			db.JobQueue.RemoveRange(strays);
			await db.SaveChangesAsync();
		}
	}

	// --- renditions (#2172): every destination publishes its EFFECTIVE content ---------

	private static async Task<Guid> _AddDestinationAsync(
		AppDbContext db,
		SeededPublication seeded,
		RenditionOverrides? overrides,
		PublicationStatus status = PublicationStatus.Scheduled
	) {
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;
		var accountId = await PublishPublicationJobHandlerSpec._SeedSecondAccountAsync(db, seeded.TenantId);
		var id = Guid.CreateVersion7();
		var publication = new Publication {
			TenantId = seeded.TenantId,
			PostId = postId,
			SocialAccountId = accountId,
			Status = status,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = PublicationIdempotencyKey.For(id),
		};
		publication.Id = id;
		db.Publication.Add(publication);
		if (overrides is not null) {
			var rendition = new Rendition { TenantId = seeded.TenantId, PublicationId = id };
			overrides.WriteTo(rendition);
			db.Rendition.Add(rendition);
		}

		await db.SaveChangesAsync();
		return id;
	}

	// Stages renditions for fresh publications of the same (post, account) as `sameAs`.
	private static async Task<StageRenditionsResult> _StageAsync(
		AppDbContext db,
		Guid tenantId,
		Guid sameAs,
		IReadOnlyList<(Guid PublicationId, RenditionOverrides? Requested)> fresh,
		IReadOnlyDictionary<Guid, (Guid SourcePublicationId, int Carried)> carried
	) {
		var publication = await db.Publication.AsNoTracking().SingleAsync(p => p.Id == sameAs);
		var post = await db.Post.AsNoTracking().SingleAsync(p => p.Id == publication.PostId);
		var account = await db.SocialAccount.AsNoTracking()
			.SingleAsync(a => a.Id == publication.SocialAccountId);
		var source = await RenditionResolver.LoadSourceAsync(db, post, CancellationToken.None);
		return await RenditionResolver.StageRenditionsAsync(
			db,
			tenantId,
			source,
			fresh.Select(entry => (entry.PublicationId, entry.Requested, account)).ToList(),
			carried,
			CancellationToken.None
		);
	}

	private static async Task<JobOutcome> _RunAsync(
		AppDbContext db,
		Guid publicationId,
		ISocialPublishService provider,
		IFileStorage? storage = null
	) {
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, provider, FakeSessions.Opened(), storage
		);
		return await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = publicationId,
					IdempotencyKey = PublicationIdempotencyKey.For(publicationId),
				}
			),
			CancellationToken.None
		);
	}

	private static RenditionOverrides _TextOverrides(params (int Position, string Text)[] texts) {
		return new RenditionOverrides(
			texts.ToDictionary(entry => entry.Position, entry => entry.Text), null
		);
	}

	private static PublishResult _Published() {
		return new PublishResult.Published("at://did:plc:x/app.bsky.feed.post/k", "https://bsky.app/x");
	}

	[Fact]
	public async Task ItShouldHandEachDestinationItsEffectiveTextImagesAndAltFromTheResolver() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		var bytes = await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db, storage, seeded.PublicationId,
			("image/png", ".png", TestImages.Png(12, 12), "first"),
			("image/jpeg", ".jpg", TestImages.Jpeg(14, 14), null)
		);
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;
		var assetIds = (await db.PostMediaAsset
			.Where(media => media.PostId == postId)
			.OrderBy(media => media.Position)
			.Select(media => media.Id)
			.ToListAsync())
			.Select(id => id.GetValueOrDefault())
			.ToList();
		// B: its own root text, the images reversed, and its own alt on the jpeg.
		var overridesForB = new RenditionOverrides(
			new Dictionary<int, string> { [0] = "override for B" },
			new RenditionMediaOverride(
				[assetIds[1], assetIds[0]],
				new Dictionary<Guid, string> { [assetIds[1]] = "b alt" }
			)
		);
		var destinationB = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, overridesForB
		);
		var providerA = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());
		var providerB = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());

		await PublishPublicationJobHandlerSpec._RunAsync(db, seeded.PublicationId, providerA, storage);
		await PublishPublicationJobHandlerSpec._RunAsync(db, destinationB, providerB, storage);

		var requestA = providerA.Requests.Should().ContainSingle().Subject;
		requestA.PostBody.Should().Be("hello from the publish job spec", "no rendition row = no overrides");
		requestA.Media.Select(media => media.AltText).Should().Equal("first", null);
		requestA.Media[0].Content.Should().Equal(bytes[0]);
		var requestB = providerB.Requests.Should().ContainSingle().Subject;
		requestB.PostBody.Should().Be("override for B");
		requestB.Media.Should().HaveCount(2);
		requestB.Media[0].Content.Should().Equal(bytes[1]);
		requestB.Media[0].AltText.Should().Be("b alt");
		requestB.Media[1].Content.Should().Equal(bytes[0]);
		requestB.Media[1].AltText.Should().Be("first", "an image with no alt override inherits the post's");
	}

	[Fact]
	public async Task ItShouldFlowASharedTextEditIntoNonOverriddenSegmentsOnly() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var destinationB = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, PublishPublicationJobHandlerSpec._TextOverrides((1, "two for B"))
		);
		// The shared text is edited AFTER both destinations were scheduled.
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;
		(await db.Post.SingleAsync(p => p.Id == postId)).Body = "edited shared";
		(await db.PostSegment.SingleAsync(segment => segment.PostId == postId && segment.Position == 2)).Body =
			"three edited";
		await db.SaveChangesAsync();
		var providerA = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());
		var providerB = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());

		await PublishPublicationJobHandlerSpec._RunAsync(db, seeded.PublicationId, providerA);
		await PublishPublicationJobHandlerSpec._RunAsync(db, destinationB, providerB);

		providerA.Requests.Single().PostBody.Should().Be("edited shared");
		providerA.Requests.Single().FollowUpSegments.Should().Equal("two", "three edited");
		providerB.Requests.Single().PostBody.Should().Be("edited shared");
		providerB.Requests.Single().FollowUpSegments.Should().Equal("two for B", "three edited");
	}

	[Fact]
	public async Task ItShouldResumeAThreadAfterTheLastPublishedSegmentWithTheEffectiveTexts() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var destinationB = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, PublishPublicationJobHandlerSpec._TextOverrides((1, "two for B"), (2, "three for B"))
		);
		db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = seeded.TenantId,
			PublicationId = destinationB,
			SegmentPosition = 0,
			ExternalRecordId = "at://r/0",
			ExternalCid = "cid-0",
			ExternalUrl = "https://u/0",
		});
		await db.SaveChangesAsync();
		var provider = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());

		await PublishPublicationJobHandlerSpec._RunAsync(db, destinationB, provider);

		var request = provider.Requests.Should().ContainSingle().Subject;
		request.CompletedSegments.Select(segment => segment.Position).Should().Equal(0);
		request.FollowUpSegments.Should().Equal("two for B", "three for B");
	}

	[Fact]
	public async Task ItShouldKeepTheCustomTextOfAFailedThreadWhenItIsReissuedWithoutOverrides() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var failed = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, PublishPublicationJobHandlerSpec._TextOverrides((0, "B-root"), (1, "B-1")),
			PublicationStatus.Failed
		);
		db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = seeded.TenantId,
			PublicationId = failed,
			SegmentPosition = 0,
			ExternalRecordId = "at://r/0",
			ExternalCid = "cid-0",
			ExternalUrl = "https://u/0",
		});
		await db.SaveChangesAsync();
		var source = await db.Publication.AsNoTracking().SingleAsync(p => p.Id == failed);

		// Re-issue of the same pair: no overrides in the request.
		var freshId = Guid.CreateVersion7();
		db.Publication.Add(new Publication {
			Id = freshId,
			TenantId = seeded.TenantId,
			PostId = source.PostId,
			SocialAccountId = source.SocialAccountId,
			Status = PublicationStatus.Scheduled,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = PublicationIdempotencyKey.For(freshId),
		});
		var carried = await ThreadSegments.CarryOverFailedProgressAsync(
			db, seeded.TenantId, source.PostId, [(freshId, source.SocialAccountId)], CancellationToken.None
		);
		(await PublishPublicationJobHandlerSpec._StageAsync(
			db, seeded.TenantId, failed, [(freshId, null)], carried
		)).Should().BeOfType<StageRenditionsResult.Staged>();
		await db.SaveChangesAsync();
		var provider = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());

		await PublishPublicationJobHandlerSpec._RunAsync(db, freshId, provider);

		var request = provider.Requests.Should().ContainSingle().Subject;
		request.CompletedSegments.Select(segment => segment.Position).Should().Equal(0);
		request.FollowUpSegments.Should().Equal("B-1", "three");
	}

	[Fact]
	public async Task ItShouldPruneTextOverridesAtPositionsAShrunkenThreadNoLongerHas() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var destination = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, PublishPublicationJobHandlerSpec._TextOverrides((0, "root B"), (2, "three B"))
		);
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;

		await ThreadSegments.PruneTextOverridesAsync(db, postId, 2, CancellationToken.None);
		await db.SaveChangesAsync();

		var overrides = await RenditionResolver.LoadOverridesAsync(
			db, destination, CancellationToken.None
		);
		overrides.Should().NotBeNull();
		overrides?.Texts.Should().Equal(new Dictionary<int, string> { [0] = "root B" });
	}

	[Fact]
	public async Task ItShouldRefuseNewOverridesAtSegmentsAReissuedThreadAlreadyCarried() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two");
		var failed = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, null, PublicationStatus.Failed
		);
		db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = seeded.TenantId,
			PublicationId = failed,
			SegmentPosition = 0,
			ExternalRecordId = "at://r/0",
			ExternalCid = "cid-0",
			ExternalUrl = "https://u/0",
		});
		await db.SaveChangesAsync();
		var freshId = Guid.CreateVersion7();
		var carried = new Dictionary<Guid, (Guid SourcePublicationId, int Carried)> {
			[freshId] = (failed, 1),
		};

		(await PublishPublicationJobHandlerSpec._StageAsync(
			db, seeded.TenantId, failed,
			[(freshId, PublishPublicationJobHandlerSpec._TextOverrides((0, "new root")))],
			carried
		)).Should().BeOfType<StageRenditionsResult.SegmentsLocked>(
			"the root segment is already on the provider"
		);
		(await PublishPublicationJobHandlerSpec._StageAsync(
			db, seeded.TenantId, failed,
			[(freshId, PublishPublicationJobHandlerSpec._TextOverrides((1, "new two")))],
			carried
		)).Should().BeOfType<StageRenditionsResult.Staged>("segment 2 is not published yet");
	}

	[Fact]
	public async Task ItShouldFailOnlyTheDestinationWhoseOverrideBreaksItsLimitAndDeriveFailedForTheMix() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var destinationB = await PublishPublicationJobHandlerSpec._AddDestinationAsync(
			db, seeded, PublishPublicationJobHandlerSpec._TextOverrides((0, new string('x', 301)))
		);
		var providerA = new FakePublishProvider(PublishPublicationJobHandlerSpec._Published());
		var providerB = new FakePublishProvider(null);

		await PublishPublicationJobHandlerSpec._RunAsync(db, seeded.PublicationId, providerA);
		await PublishPublicationJobHandlerSpec._RunAsync(db, destinationB, providerB);

		providerB.Requests.Should().BeEmpty("the over-limit override is refused before any provider call");
		var a = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, seeded.PublicationId);
		var b = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, destinationB);
		a.Status.Should().Be(PublicationStatus.Published);
		b.Status.Should().Be(PublicationStatus.Failed);
		b.FailureCategory.Should().Be(PublicationFailureCategory.FixContent);
		b.LastError.Should().Contain("too long").And.Contain("301");
		PostStatusDerivation.Derive([a, b]).Should().Be(DerivedPostStatus.Failed);
	}

	// --- fakes -----------------------------------------------------------------------

	private static async Task<IReadOnlyList<byte[]>> _SeedImagesAsync(
		AppDbContext db,
		IFileStorage storage,
		Guid publicationId,
		params (string ContentType, string Extension, byte[] Bytes, string? Alt)[] images
	) {
		var publication = await db.Publication.SingleAsync(p => p.Id == publicationId);
		var post = await db.Post.SingleAsync(p => p.Id == publication.PostId);
		var position = 0;
		foreach (var image in images) {
			using var stream = new MemoryStream(image.Bytes);
			var path = await storage.SaveAsync(stream, image.Extension);
			db.PostMediaAsset.Add(new PostMediaAsset {
				TenantId = publication.TenantId,
				PostId = post.GetRequiredId(),
				Position = position,
				RelativePath = path,
				ContentType = image.ContentType,
				AltText = image.Alt,
				WidthPx = 10,
				HeightPx = 10,
				SizeBytes = image.Bytes.Length,
				UploadedByUserId = post.CreatedByUserId,
			});
			position += 1;
		}
		await db.SaveChangesAsync();
		return images.Select(image => image.Bytes).ToList();
	}

	[Fact]
	public async Task ItShouldHandTheProviderTheImagesInOrderWithTheirBytesAndAlt() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		var bytes = await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db,
			storage,
			seeded.PublicationId,
			("image/png", ".png", TestImages.Png(12, 12), "first"),
			("image/jpeg", ".jpg", TestImages.Jpeg(14, 14), null)
		);
		var publishProvider = new FakePublishProvider(
			new PublishResult.Published("at://did:plc:x/app.bsky.feed.post/k", "https://bsky.app/x")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, FakeSessions.Opened(), storage
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var media = publishProvider.Requests.Should().ContainSingle().Subject.Media;
		media.Should().HaveCount(2);
		media[0].AltText.Should().Be("first");
		media[0].ContentType.Should().Be("image/png");
		media[0].Content.Should().Equal(bytes[0]);
		media[1].AltText.Should().BeNull();
		media[1].Content.Should().Equal(bytes[1]);
	}

	[Fact]
	public async Task ItShouldFailWithoutRetryNamingTheImageWhenItsFileIsMissingFromStorage() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db,
			storage,
			seeded.PublicationId,
			("image/png", ".png", TestImages.Png(12, 12), null),
			("image/png", ".png", TestImages.Png(13, 13), null)
		);
		var secondPath = await db.PostMediaAsset
			.Where(media => media.Position == 1 && media.TenantId == seeded.TenantId)
			.Select(media => media.RelativePath)
			.SingleAsync();
		await storage.DeleteAsync(secondPath);
		var publishProvider = new FakePublishProvider(null);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, FakeSessions.Opened(), storage
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>("a content failure is terminal, never retried");
		publishProvider.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.MediaMissing);
		publication.LastError.Should().BeNull();
		publication.FailureImage.Should().Be(2);
		publication.FailureSegment.Should().BeNull("the root segment is not named");
	}

	[Fact]
	public async Task ItShouldFailAtDispatchWhenAnAttachedImageIsOfAnUnacceptedType() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db,
			storage,
			seeded.PublicationId,
			("image/gif", ".gif", [1, 2, 3], null)
		);
		var publishProvider = new FakePublishProvider(null);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db, publishProvider, FakeSessions.Opened(), storage
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		publishProvider.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Contain("Image 1");
	}

	[Fact]
	public async Task ItShouldPauseAllOtherScheduledPublicationsOfTheSameAccountOnCredentialFailure() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var s1 = await PublishPublicationJobHandlerSpec._SeedSiblingAsync(db, seeded.TenantId, seeded.SocialAccountId, PublicationStatus.Scheduled);
		var s2 = await PublishPublicationJobHandlerSpec._SeedSiblingAsync(db, seeded.TenantId, seeded.SocialAccountId, PublicationStatus.Scheduled);
		var otherAccount = await PublishPublicationJobHandlerSpec._SeedSecondAccountAsync(db, seeded.TenantId);
		var s3 = await PublishPublicationJobHandlerSpec._SeedSiblingAsync(db, seeded.TenantId, otherAccount, PublicationStatus.Scheduled);

		var sessionProvider = FakeSessions.AccountFailure(
			"the app password 'correct-horse-battery' was revoked"
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, new FakePublishProvider(null), sessionProvider);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var failing = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, seeded.PublicationId);
		failing.Status.Should().Be(PublicationStatus.Paused);

		foreach (var siblingId in new[] { s1, s2 }) {
			var sibling = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, siblingId);
			sibling.Status.Should().Be(
				PublicationStatus.Paused,
				"scheduled siblings of a broken account must not stay queued behind dead credentials"
			);
			sibling.FailureReason.Should().Be(PublicationFailureReason.AccountNeedsReconnect);
		}

		// A different account's publication is nobody else's failure.
		var untouched = await PublishPublicationJobHandlerSpec._FreshPublicationAsync(db, s3);
		untouched.Status.Should().Be(PublicationStatus.Scheduled);
		untouched.LastError.Should().BeNull();

		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
	}

	[Fact]
	public async Task ItShouldKeepSweepCausesSanitised() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._SeedSiblingAsync(db, seeded.TenantId, seeded.SocialAccountId, PublicationStatus.Scheduled);

		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			db,
			new FakePublishProvider(null),
			FakeSessions.AccountFailure(
				"InvalidToken: the app password 'app-password-hunter2' was rejected by the PDS"
			)
		);

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = seeded.PublicationId,
					IdempotencyKey = seeded.IdempotencyKey,
				}
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var paused = await db.Publication
			.Where(p => p.SocialAccountId == seeded.SocialAccountId
				&& p.Status == PublicationStatus.Paused)
			.ToListAsync();
		paused.Should().HaveCount(2, "the failing run plus its scheduled sibling");
		foreach (var publication in paused) {
			publication.LastError.Should().NotBeNull();
			publication.LastError.Required().Should().Contain("[redacted]");
			publication.LastError.Required().Should().NotContain("app-password-hunter2");
		}

		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.LastError.Should().NotContain("app-password-hunter2");
	}

	private static async Task _AddFollowUpsAsync(
		AppDbContext db,
		SeededPublication seeded,
		params string[] bodies
	) {
		var postId = (await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId)).PostId;
		for (var index = 0; index < bodies.Length; index++) {
			db.PostSegment.Add(new PostSegment {
				TenantId = seeded.TenantId,
				PostId = postId,
				Position = index + 1,
				Body = bodies[index],
			});
		}

		await db.SaveChangesAsync();
	}

	private static PublishPublicationPayload _PayloadOf(SeededPublication seeded) {
		return new PublishPublicationPayload {
			PublicationId = seeded.PublicationId,
			IdempotencyKey = seeded.IdempotencyKey,
		};
	}

	[Fact]
	public async Task ItShouldPersistEachSegmentAsItLandsAndNameTheProgressWhenALaterSegmentFails() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var provider = new ThreadPublishProvider(
			landBeforeFailing: 2,
			new PublishResult.ContentFailure("400 InvalidRequest: bad record")
		);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened());

		var outcome = await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Requests.Should().ContainSingle();
		provider.Requests[0].FollowUpSegments.Should().Equal("two", "three");
		var stored = await db.PublicationSegmentResult
			.Where(result => result.PublicationId == seeded.PublicationId)
			.OrderBy(result => result.SegmentPosition)
			.ToListAsync();
		stored.Select(result => result.SegmentPosition).Should().Equal(0, 1);
		stored[1].ExternalCid.Should().Be("cid-1");
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Be("400 InvalidRequest: bad record");
		publication.FailureReason.Should().Be(PublicationFailureReason.ContentRefused);
		publication.FailureSegment.Should().Be(3);
		publication.FailureSegmentTotal.Should().Be(3);
	}

	[Fact]
	public async Task ItShouldPauseWithTheSegmentNumbersWhenALaterSegmentNeedsAReconnect() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var provider = new ThreadPublishProvider(
			landBeforeFailing: 1,
			new PublishResult.AccountFailure("InvalidToken: the session was revoked")
		);

		await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened()).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureReason.Should().Be(PublicationFailureReason.AccountNeedsReconnect);
		publication.LastError.Should().Be("InvalidToken: the session was revoked");
		publication.FailureDetail().Should().Be(new PublicationFailureDetail(2, 3, null));
	}

	[Fact]
	public async Task ItShouldResumeFromTheStoredSegmentsWithoutRepublishingThem() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var first = new ThreadPublishProvider(2, new PublishResult.TransientFailure("503 later"));
		var firstOutcome = await PublishPublicationJobHandlerSpec._NewHandler(db, first, FakeSessions.Opened())
			.HandleAsync(
				PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
				CancellationToken.None
			);
		firstOutcome.Should().BeOfType<JobOutcome.Retry>();

		var second = new ThreadPublishProvider(1, new PublishResult.Published("at://root", "https://root"));
		var secondOutcome = await PublishPublicationJobHandlerSpec._NewHandler(db, second, FakeSessions.Opened())
			.HandleAsync(
				PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded), attempts: 1),
				CancellationToken.None
			);

		secondOutcome.Should().BeOfType<JobOutcome.Success>();
		second.Requests[0].CompletedSegments.Select(segment => segment.Position).Should().Equal(0, 1);
		second.Requests[0].CompletedSegments[1].Cid.Should().Be("cid-1");
		var stored = await db.PublicationSegmentResult
			.Where(result => result.PublicationId == seeded.PublicationId)
			.Select(result => result.SegmentPosition)
			.ToListAsync();
		stored.Order().Should().Equal(0, 1, 2);
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Published);
	}

	[Fact]
	public async Task ItShouldFailAtDispatchNamingTheSegmentWhenAFollowUpIsOverTheLimit() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "fine", new string('b', 301));
		var provider = new FakePublishProvider(null);

		await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened()).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		provider.Requests.Should().BeEmpty();
		var publication = await db.Publication.SingleAsync(p => p.Id == seeded.PublicationId);
		await db.Entry(publication).ReloadAsync();
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Contain("Segment 3").And.Contain("301");
	}

	// ── Write-attempt journal + reconciliation (#2176) ─────────────────────────

	private sealed class AllEnabled : IProviderAvailability {
		public bool IsEnabled(SocialProvider provider) {
			return true;
		}
	}

	private sealed class BlueskyDisabled : IProviderAvailability {
		public bool IsEnabled(SocialProvider provider) {
			return provider != SocialProvider.Bluesky;
		}
	}

	private sealed class JournalingProvider : ISocialPublishService {
		private readonly Func<JournalingProvider, PublishRequest, CancellationToken, Task<PublishResult>> _Publish;
		private readonly ReconcileResult? _Reconcile;

		public JournalingProvider(
			Func<JournalingProvider, PublishRequest, CancellationToken, Task<PublishResult>> publish,
			ReconcileResult? reconcile = null
		) {
			this._Publish = publish;
			this._Reconcile = reconcile;
		}

		public List<PublishRequest> Requests { get; } = [];

		public List<ReconcileRequest> Reconciles { get; } = [];

		public int Writes { get; private set; }

		public bool Supported { get; init; } = true;

		public bool IsSupported(SocialProvider provider, DeliveryRoute route) {
			return this.Supported;
		}

		// The connection a real publisher read the key from, reported before the write.
		public Guid? KeyConnection { get; init; }

		public async Task<PublishResult> PublishAsync(
			PublishRequest request,
			CancellationToken cancellationToken
		) {
			this.Requests.Add(request);
			return await this._Publish(this, request, cancellationToken);
		}

		public Task<ReconcileResult> ReconcileAsync(
			ReconcileRequest request,
			CancellationToken cancellationToken
		) {
			this.Reconciles.Add(request);
			if (this._Reconcile is null) {
				throw new InvalidOperationException("no reconcile configured");
			}

			return Task.FromResult(this._Reconcile);
		}

		public static async Task LandAsync(
			PublishRequest request,
			CompletedSegment segment,
			CancellationToken token
		) {
			if (request.OnSegmentCompleted is not null) {
				await request.OnSegmentCompleted(segment, token);
			}
		}

		// The write a real provider does: journal first, then the HTTP call.
		public async Task BeginWriteAsync(PublishRequest request, int position, CancellationToken token) {
			this.Writes += 1;
			if (this.KeyConnection is { } connection) {
				request.OnAggregatorConnection?.Invoke(connection);
			}

			if (request.OnBeforeWrite is not null) {
				await request.OnBeforeWrite(position, token);
			}
		}
	}

	private static Task<JobOutcome> _RunAsync(
		AppDbContext db,
		ISocialPublishService provider,
		SeededPublication seeded,
		int attempts = 0,
		int maxAttempts = 5
	) {
		return PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened()).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				PublishPublicationJobHandlerSpec._PayloadOf(seeded), attempts, maxAttempts
			),
			CancellationToken.None
		);
	}

	private async Task<List<PublishAttempt>> _AttemptsAsync(Guid publicationId) {
		using var fresh = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		return await fresh.PublishAttempt
			.AsNoTracking()
			.Where(attempt => attempt.PublicationId == publicationId)
			.OrderBy(attempt => attempt.CreatedAt)
			.ToListAsync();
	}

	private static async Task<Publication> _ReloadAsync(AppDbContext db, Guid publicationId) {
		var publication = await db.Publication.SingleAsync(p => p.Id == publicationId);
		await db.Entry(publication).ReloadAsync();
		return publication;
	}

	[Fact]
	public async Task ItShouldCommitTheJournalRowBeforeTheProviderWriteSoACrashLeavesProofOfTheAttempt() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var provider = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			throw new InvalidOperationException("worker killed mid-call");
		});

		var act = () => PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded);

		await act.Should().ThrowAsync<InvalidOperationException>();
		var rows = await this._AttemptsAsync(seeded.PublicationId);
		var row = rows.Should().ContainSingle().Subject;
		row.SubmissionState.Should().Be(SubmissionState.NotSent);
		row.SegmentPosition.Should().Be(0);
		row.Operation.Should().Be("create_post");
		row.IdempotencyKey.Should().Be(seeded.IdempotencyKey);
		row.ContentFingerprint.Should().MatchRegex("^[0-9a-f]{64}$")
			.And.NotContain("hello", "the post text is never stored");
	}

	[Fact]
	public async Task ItShouldNeverDoubleWriteWhenARecoveredJobFindsTheRecordAfterACrash() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var crashing = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			throw new InvalidOperationException("worker killed mid-call");
		});
		await FluentActions.Awaiting(() => PublishPublicationJobHandlerSpec._RunAsync(db, crashing, seeded))
			.Should().ThrowAsync<InvalidOperationException>();

		var found = new CompletedSegment(0, "at://did:plc:x/app.bsky.feed.post/pub-k", "cid-0", "https://bsky.app/p/k");
		var recovered = new JournalingProvider(
			(_, request, _) => Task.FromResult<PublishResult>(new PublishResult.Published(
				request.CompletedSegments[0].RecordId, request.CompletedSegments[0].RecordUrl
			)),
			new ReconcileResult.Found(found)
		);
		using var recoveryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(recoveryDb, recovered, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>();
		recovered.Writes.Should().Be(0, "the record was found, nothing is created again");
		recovered.Reconciles.Should().ContainSingle().Which.SegmentPosition.Should().Be(0);
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(recoveryDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.ExternalRecordId.Should().Be(found.RecordId);
		(await this._AttemptsAsync(seeded.PublicationId)).Should().ContainSingle()
			.Which.SubmissionState.Should().Be(SubmissionState.Accepted);
	}

	[Fact]
	public async Task ItShouldMarkTheAttemptUnknownAndBackOffOnAnAmbiguousAnswerThenResendOnceWhenConfirmedAbsent() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the PDS did not answer in time");
		});

		var firstOutcome = await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		firstOutcome.Should().BeOfType<JobOutcome.Retry>().Which.Error.Should().Contain("did not answer");
		(await this._AttemptsAsync(seeded.PublicationId)).Should().ContainSingle()
			.Which.SubmissionState.Should().Be(SubmissionState.Unknown);

		var second = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://r", "https://r");
			},
			new ReconcileResult.SafeToResend()
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var secondOutcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		secondOutcome.Should().BeOfType<JobOutcome.Success>();
		second.Reconciles.Should().ContainSingle("the lookup runs before the resend");
		second.Writes.Should().Be(1);
		var rows = await this._AttemptsAsync(seeded.PublicationId);
		rows.Select(row => row.SubmissionState).Should().Equal(SubmissionState.Superseded, SubmissionState.Accepted);
	}

	[Fact]
	public async Task ItShouldAskTheProviderToVerifyTheSegmentTextWhenResendingUnderTheSameKey() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the instance did not answer in time");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		var second = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://r", "https://r");
			},
			new ReconcileResult.SafeToResend()
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);

		await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		second.Requests.Should().ContainSingle().Which.ResendPosition.Should().Be(0);
		first.Requests.Should().ContainSingle().Which.ResendPosition.Should().BeNull("a first send has nothing to verify");
	}

	[Fact]
	public async Task ItShouldKeepAConfirmedLiveStatusInTheJournalWhenItsContentIsRefusedWithoutRetry() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var provider = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.ContentFailure("a status already holds other text", StatusExists: true);
		});

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded);

		outcome.Should().NotBeOfType<JobOutcome.Retry>();
		(await this._AttemptsAsync(seeded.PublicationId)).Should().ContainSingle()
			.Which.SubmissionState.Should().Be(SubmissionState.Unknown, "a re-issue must still look for the live status");
		(await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId)).Status
			.Should().BeOneOf(PublicationStatus.Failed, PublicationStatus.Paused);
	}

	[Fact]
	public async Task ItShouldNotWriteAndBackOffWhenTheLookupIsUnavailable() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("connection reset");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		var second = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.Unavailable("the PDS is down")
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Retry>().Which.Error.Should().Contain("PDS is down");
		second.Requests.Should().BeEmpty();
		(await this._AttemptsAsync(seeded.PublicationId)).Should().ContainSingle()
			.Which.SubmissionState.Should().Be(SubmissionState.Unknown);
	}

	[Fact]
	public async Task ItShouldSnapshotTheConnectionTheKeyCameFromNotTheCurrentOne() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var keyFrom = Guid.NewGuid();
		var provider = new FakePublishProvider(
			PublishPublicationJobHandlerSpec._Published(), beforeWrite: true, keyConnection: keyFrom
		);

		await PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded);

		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.AggregatorConnectionId.Should().Be(keyFrom, "the key's own connection, not a second read");
	}

	[Fact]
	public async Task ItShouldParkAnAggregatedWriteForReviewWhenTheAccountMovedToNativeBeforeTheResend() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the aggregator did not answer in time");
		}) { KeyConnection = connection.GetRequiredId() };
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.DeliveryRoute = DeliveryRoute.Native;
		account.AggregatorKind = null;
		await db.SaveChangesAsync();

		var second = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.SafeToResend()
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>();
		second.Requests.Should().BeEmpty("an aggregated write is never re-sent natively");
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	// #2739 review: an earlier aggregated write whose outcome is unknown is checked with the
	// aggregator BEFORE the network is declared unsupported on the account's new native route.
	[Fact]
	public async Task ItShouldParkAsLeftAggregatorNotProviderNotSupportedWhenAnUnknownAggregatedWriteCannotBeResent() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the aggregator did not answer in time");
		}) { KeyConnection = connection.GetRequiredId() };
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		await PublishPublicationJobHandlerSpec._MoveToNativeAsync(db, seeded);

		var second = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.SafeToResend()
		) { Supported = false };
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>();
		second.Reconciles.Should().ContainSingle("the aggregator is asked first");
		second.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.FailureReason.Should().Be(PublicationFailureReason.LeftAggregator);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	[Fact]
	public async Task ItShouldAdoptAnUnknownAggregatedWriteTheAggregatorFoundEvenWhenTheNetworkIsNowUnsupported() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the aggregator did not answer in time");
		}) { KeyConnection = connection.GetRequiredId() };
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		await PublishPublicationJobHandlerSpec._MoveToNativeAsync(db, seeded);

		var found = new CompletedSegment(0, "fb-found", "cid-0", "https://fb.example/found");
		var second = new JournalingProvider(
			(_, request, _) => Task.FromResult<PublishResult>(new PublishResult.Published(
				request.CompletedSegments[0].RecordId, request.CompletedSegments[0].RecordUrl
			)),
			new ReconcileResult.Found(found)
		) { Supported = false };
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.ExternalRecordId.Should().Be("fb-found");
	}

	private static async Task _MoveToNativeAsync(AppDbContext db, SeededPublication seeded) {
		var account = await db.SocialAccount.SingleAsync(a => a.Id == seeded.SocialAccountId);
		account.DeliveryRoute = DeliveryRoute.Native;
		account.AggregatorKind = null;
		await db.SaveChangesAsync();
	}

	[Fact]
	public async Task ItShouldResendAnAggregatedWriteWithTheSnapshottedConnectionsKey() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var connection = await PublishPublicationJobHandlerSpec._AggregateAsync(db, seeded);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the aggregator did not answer in time");
		}) { KeyConnection = connection.GetRequiredId() };
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		var second = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("fb-1", "https://fb.example/1");
			},
			new ReconcileResult.SafeToResend()
		) { KeyConnection = connection.GetRequiredId() };
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		first.Requests.Should().ContainSingle().Which.AggregatorConnectionId.Should().BeNull();
		second.Requests.Should().ContainSingle().Which.AggregatorConnectionId
			.Should().Be(connection.GetRequiredId(), "the resend reads the key it was first sent with");
	}

	[Fact]
	public async Task ItShouldParkAsNeedsReviewWithoutAnyWriteWhenTheProviderCannotConfirm() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502 bad gateway");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		var second = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.NeedsReview("Mastodon can no longer confirm whether the post went out")
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>("zero automatic retries");
		second.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
		publication.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		publication.LastError.Should().Be(
			"Mastodon can no longer confirm whether the post went out",
			"only the provider text is stored; the sentence is the front's"
		);
	}

	private static JournalingProvider _AmbiguousFirstWrite() {
		return new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502 bad gateway");
		});
	}

	[Fact]
	public async Task ItShouldParkAsMaybePublishedAndKeepNoStrayDetailWhenTheOperatorDisablesTheProviderAfterAnOpenWrite() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._RunAsync(
			db, PublishPublicationJobHandlerSpec._AmbiguousFirstWrite(), seeded
		);

		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var handler = PublishPublicationJobHandlerSpec._NewHandler(
			retryDb, new FakePublishProvider(null), FakeSessions.Opened(), null, new BlueskyDisabled()
		);
		await handler.HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded), 1),
			CancellationToken.None
		);

		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		publication.FailureSegment.Should().BeNull("a single post has no progress");
		publication.FailureImage.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldParkAsMaybePublishedWithoutALoneImageNumberWhenAnImageIsMissingAfterAnOpenWrite() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._RunAsync(
			db, PublishPublicationJobHandlerSpec._AmbiguousFirstWrite(), seeded
		);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db, storage, seeded.PublicationId, ("image/png", ".png", TestImages.Png(12, 12), null)
		);
		var path = await db.PostMediaAsset
			.Where(media => media.TenantId == seeded.TenantId)
			.Select(media => media.RelativePath)
			.SingleAsync();
		await storage.DeleteAsync(path);

		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await PublishPublicationJobHandlerSpec._NewHandler(
			retryDb, new FakePublishProvider(null), FakeSessions.Opened(), storage
		).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded), 1),
			CancellationToken.None
		);

		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(retryDb, seeded.PublicationId);
		publication.FailureReason.Should().Be(PublicationFailureReason.AlreadyMaybePublished);
		publication.FailureImage.Should().BeNull("the image belongs to a reason the parked row no longer carries");
	}

	[Fact]
	public async Task ItShouldAskTheUserInsteadOfFailingWhenAnAmbiguousWriteExhaustsItsAttempts() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var provider = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("the instance did not answer in time");
		});

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded, attempts: 4, maxAttempts: 5);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused, "Failed would free the slot for a second delivery");
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	[Fact]
	public async Task ItShouldReconcileTheAmbiguousSegmentOfAThreadAndContinueAfterIt() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, seeded, "two", "three");
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			await JournalingProvider.LandAsync(
				request,
				new CompletedSegment(0, "at://r/0", "cid-0", "https://u/0"), token
			);
			await self.BeginWriteAsync(request, 1, token);
			return new PublishResult.Ambiguous("connection reset after send");
		});

		var firstOutcome = await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		firstOutcome.Should().BeOfType<JobOutcome.Retry>().Which.Error.Should().Be("connection reset after send");
		(await this._AttemptsAsync(seeded.PublicationId)).Select(row => (row.SegmentPosition, row.SubmissionState))
			.Should().Equal((0, SubmissionState.Accepted), (1, SubmissionState.Unknown));

		var second = new JournalingProvider(
			(_, request, _) => Task.FromResult<PublishResult>(new PublishResult.Published("at://r/0", "https://u/0")),
			new ReconcileResult.Found(new CompletedSegment(1, "at://r/1", "cid-1", "https://u/1"))
		);
		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded, attempts: 1);

		second.Reconciles.Should().ContainSingle().Which.SegmentPosition.Should().Be(1);
		second.Requests[0].CompletedSegments.Select(segment => segment.Position).Should().Equal(0, 1);
		second.Requests[0].CompletedSegments[1].Cid.Should().Be("cid-1");
		var stored = await retryDb.PublicationSegmentResult
			.Where(result => result.PublicationId == seeded.PublicationId)
			.Select(result => result.SegmentPosition)
			.ToListAsync();
		stored.Order().Should().Equal(0, 1);
	}

	[Fact]
	public async Task ItShouldSkipReconciliationOnceTheUserRetriesANeedsReviewPublication() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded, attempts: 4, maxAttempts: 5);

		using var retryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		await new PublicationStatusTransitionService(retryDb).RetryAsync(
			new RetryPublicationArgs(seeded.PublicationId, seeded.TenantId, SupersedeUnresolvedAttempts: true),
			CancellationToken.None
		);
		(await this._AttemptsAsync(seeded.PublicationId)).Should().OnlyContain(
			row => row.SubmissionState == SubmissionState.Superseded,
			"the journal is closed in the same transaction as the move to Scheduled"
		);
		var second = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Published("at://r", "https://r");
		});

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(retryDb, second, seeded);

		outcome.Should().BeOfType<JobOutcome.Success>();
		second.Reconciles.Should().BeEmpty("the user already reviewed the role");
		second.Writes.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldParkAsNeedsReviewNotFailedWhenTheSessionBlipsOnTheLastAttemptAfterAnAmbiguousWrite() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);

		using var lastDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var blip = new FakeSocialSessionProvider(new SocialSessionResult.Transient("auth server blip"));
		var outcome = await PublishPublicationJobHandlerSpec._NewHandler(
			lastDb, new FakePublishProvider(null), blip
		).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				PublishPublicationJobHandlerSpec._PayloadOf(seeded), attempts: 4, maxAttempts: 5
			),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(lastDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused, "Failed would free the slot for a duplicate");
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	[Fact]
	public async Task ItShouldParkAsNeedsReviewNotFailedWhenTheBodyNoLongerFitsAfterAnAmbiguousWrite() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var first = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, first, seeded);
		using var editDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var post = await editDb.Post.SingleAsync(p => p.TenantId == seeded.TenantId);
		post.Body = new string('x', 5000);
		await editDb.SaveChangesAsync();

		await PublishPublicationJobHandlerSpec._RunAsync(editDb, new FakePublishProvider(null), seeded, attempts: 1);

		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(editDb, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	[Fact]
	public async Task ItShouldTreatASegmentWithAStoredResultAsDeliveredInsteadOfParking() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		// Crash between the segment-result save and the journal resolve.
		var crashing = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			db.PublicationSegmentResult.Add(new PublicationSegmentResult {
				TenantId = seeded.TenantId,
				PublicationId = seeded.PublicationId,
				SegmentPosition = 0,
				ExternalRecordId = "at://r/0",
				ExternalCid = "cid-0",
				ExternalUrl = "https://u/0",
			});
			await db.SaveChangesAsync(token);
			throw new InvalidOperationException("worker killed");
		});
		await FluentActions.Awaiting(() => PublishPublicationJobHandlerSpec._RunAsync(db, crashing, seeded))
			.Should().ThrowAsync<InvalidOperationException>();

		var second = new JournalingProvider(
			(_, request, _) => Task.FromResult<PublishResult>(new PublishResult.Published("at://r/0", "https://u/0"))
		);
		using var recoveryDb = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(recoveryDb, second, seeded, attempts: 1);

		outcome.Should().BeOfType<JobOutcome.Success>();
		second.Reconciles.Should().BeEmpty("the stored segment result proves delivery");
		(await PublishPublicationJobHandlerSpec._ReloadAsync(recoveryDb, seeded.PublicationId))
			.Status.Should().Be(PublicationStatus.Published);
		(await this._AttemptsAsync(seeded.PublicationId)).Should().ContainSingle()
			.Which.SubmissionState.Should().Be(SubmissionState.Accepted);
	}

	[Fact]
	public async Task ItShouldLetTheUserMarkANeedsReviewPublicationPublishedButNothingElse() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Scheduled);
		var provider = new JournalingProvider(async (self, request, token) => {
			await self.BeginWriteAsync(request, 0, token);
			return new PublishResult.Ambiguous("502");
		});
		await PublishPublicationJobHandlerSpec._RunAsync(db, provider, seeded, attempts: 4, maxAttempts: 5);
		var transitions = new PublicationStatusTransitionService(db);
		var args = new MarkPublicationReviewedPublishedArgs(seeded.PublicationId, seeded.TenantId);

		var foreign = await transitions.MarkReviewedPublishedAsync(
			new MarkPublicationReviewedPublishedArgs(seeded.PublicationId, Guid.NewGuid()), CancellationToken.None
		);
		var done = await transitions.MarkReviewedPublishedAsync(args, CancellationToken.None);
		var again = await transitions.MarkReviewedPublishedAsync(args, CancellationToken.None);

		foreign.Should().Be(ReviewedPublishedResult.NotFound);
		done.Should().Be(ReviewedPublishedResult.Published);
		again.Should().Be(ReviewedPublishedResult.NotNeedsReview);
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.FailureCategory.Should().BeNull();
		(await this._AttemptsAsync(seeded.PublicationId)).Should().OnlyContain(
			row => row.SubmissionState == SubmissionState.Accepted, "the journal rows are resolved"
		);
	}

	// ── Per-segment images and re-issued threads (#2181) ──────────────────────

	private static async Task<Guid> _AddSegmentAsync(
		AppDbContext db,
		SeededPublication seeded,
		int position,
		string body,
		IFileStorage storage,
		params (string ContentType, string Extension, byte[] Bytes, string? Alt)[] images
	) {
		var post = await db.Post.SingleAsync(p =>
			p.Id == db.Publication.Single(x => x.Id == seeded.PublicationId).PostId);
		var segment = new PostSegment {
			TenantId = seeded.TenantId,
			PostId = post.GetRequiredId(),
			Position = position,
			Body = body,
		};
		db.PostSegment.Add(segment);
		await db.SaveChangesAsync();
		for (var index = 0; index < images.Length; index++) {
			using var stream = new MemoryStream(images[index].Bytes);
			var path = await storage.SaveAsync(stream, images[index].Extension);
			db.PostSegmentMediaAsset.Add(new PostSegmentMediaAsset {
				TenantId = seeded.TenantId,
				PostId = post.GetRequiredId(),
				SegmentId = segment.GetRequiredId(),
				Position = index,
				RelativePath = path,
				ContentType = images[index].ContentType,
				AltText = images[index].Alt,
				WidthPx = 10,
				HeightPx = 10,
				SizeBytes = images[index].Bytes.Length,
				UploadedByUserId = post.CreatedByUserId,
			});
		}

		await db.SaveChangesAsync();
		return segment.GetRequiredId();
	}

	[Fact]
	public async Task ItShouldHandEachFollowUpItsOwnImagesAndKeepThemOffTheRootSegment() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		var rootBytes = TestImages.Png(12, 12);
		var secondBytes = TestImages.Jpeg(14, 14);
		var thirdBytes = TestImages.Png(16, 16);
		await PublishPublicationJobHandlerSpec._SeedImagesAsync(
			db, storage, seeded.PublicationId, ("image/png", ".png", rootBytes, "root alt")
		);
		await PublishPublicationJobHandlerSpec._AddSegmentAsync(
			db, seeded, 1, "two", storage, ("image/jpeg", ".jpg", secondBytes, "second alt")
		);
		await PublishPublicationJobHandlerSpec._AddSegmentAsync(db, seeded, 2, "three", storage);
		await PublishPublicationJobHandlerSpec._AddSegmentAsync(
			db, seeded, 3, "four", storage, ("image/png", ".png", thirdBytes, null)
		);
		var provider = new FakePublishProvider(new PublishResult.Published("at://r", "https://r"));

		var outcome = await PublishPublicationJobHandlerSpec._NewHandler(
			db, provider, FakeSessions.Opened(), storage
		).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		outcome.Should().BeOfType<JobOutcome.Success>();
		var request = provider.Requests.Should().ContainSingle().Subject;
		request.Media.Should().ContainSingle().Which.Content.Should().Equal(rootBytes);
		request.FollowUpMedia.Should().HaveCount(3);
		request.FollowUpMedia[0].Should().ContainSingle().Which.AltText.Should().Be("second alt");
		request.FollowUpMedia[0][0].Content.Should().Equal(secondBytes);
		request.FollowUpMedia[1].Should().BeEmpty();
		request.FollowUpMedia[2].Should().ContainSingle().Which.Content.Should().Equal(thirdBytes);
	}

	[Fact]
	public async Task ItShouldFailWithoutRetryNamingTheSegmentWhenAFollowUpImageIsMissingFromStorage() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		await PublishPublicationJobHandlerSpec._AddSegmentAsync(
			db, seeded, 1, "two", storage, ("image/png", ".png", TestImages.Png(12, 12), null)
		);
		var asset = await db.PostSegmentMediaAsset.SingleAsync();
		await storage.DeleteAsync(asset.RelativePath);
		var provider = new FakePublishProvider(null);

		await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened(), storage).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		provider.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.FailureReason.Should().Be(PublicationFailureReason.MediaMissing);
		publication.FailureImage.Should().Be(1);
		publication.FailureSegment.Should().Be(2);
	}

	[Fact]
	public async Task ItShouldFailAtDispatchNamingTheSegmentWhenAFollowUpHasMoreImagesThanTheDestinationTakes() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var seeded = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.InProgress);
		var storage = PublishPublicationJobHandlerSpec._NewStorage();
		var five = Enumerable.Range(0, 5)
			.Select(index => ("image/png", ".png", TestImages.Png(10 + index, 10), (string?)null))
			.ToArray();
		await PublishPublicationJobHandlerSpec._AddSegmentAsync(db, seeded, 1, "two", storage, five);
		var provider = new FakePublishProvider(null);

		await PublishPublicationJobHandlerSpec._NewHandler(db, provider, FakeSessions.Opened(), storage).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(PublishPublicationJobHandlerSpec._PayloadOf(seeded)),
			CancellationToken.None
		);

		provider.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, seeded.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Failed);
		publication.LastError.Should().Contain("Segment 2").And.Contain("too many images");
	}

	// A re-issued publication (new row, new key) next to the failed one it replaces.
	private static async Task<(SeededPublication Failed, SeededPublication Fresh)> _SeedReissueAsync(
		AppDbContext db,
		params (int Position, SubmissionState State)[] failedAttempts
	) {
		var failed = await PublishPublicationJobHandlerSpec._SeedAsync(db, PublicationStatus.Failed);
		var postId = (await db.Publication.SingleAsync(p => p.Id == failed.PublicationId)).PostId;
		foreach (var (position, state) in failedAttempts) {
			db.PublishAttempt.Add(new PublishAttempt {
				TenantId = failed.TenantId,
				PublicationId = failed.PublicationId,
				SegmentPosition = position,
				AttemptNumber = 1,
				Operation = position == 0 ? "create_post" : "create_reply",
				ContentFingerprint = "fp",
				IdempotencyKey = failed.IdempotencyKey,
				SubmissionState = state,
			});
		}

		await db.SaveChangesAsync();
		var publication = new Publication {
			TenantId = failed.TenantId,
			PostId = postId,
			SocialAccountId = failed.SocialAccountId,
			Status = PublicationStatus.Scheduled,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = "placeholder",
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();
		publication.IdempotencyKey = PublicationIdempotencyKey.For(publication.GetRequiredId());
		await db.SaveChangesAsync();
		return (
			failed,
			new SeededPublication(
				failed.TenantId, failed.SocialAccountId, publication.GetRequiredId(), publication.IdempotencyKey
			)
		);
	}

	[Fact]
	public async Task ItShouldAdoptTheRecordAFailedPublicationWroteButNeverRecordedInsteadOfPostingItAgain() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (failed, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (0, SubmissionState.Unknown));
		var found = new CompletedSegment(0, "at://did:plc:x/app.bsky.feed.post/pub-old", "cid-old", "https://bsky.app/p/old");
		var provider = new JournalingProvider(
			(_, request, _) => Task.FromResult<PublishResult>(new PublishResult.Published(
				request.CompletedSegments[0].RecordId, request.CompletedSegments[0].RecordUrl
			)),
			new ReconcileResult.Found(found)
		);

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Writes.Should().Be(0, "the record already exists under the failed publication's key");
		var lookup = provider.Reconciles.Should().ContainSingle().Subject;
		lookup.IdempotencyKey.Should().Be(failed.IdempotencyKey);
		lookup.PublicationId.Should().Be(fresh.PublicationId);
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, fresh.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Published);
		publication.ExternalRecordId.Should().Be(found.RecordId);
	}

	[Fact]
	public async Task ItShouldWriteNormallyWhenTheFailedPublicationsWriteIsConfirmedAbsent() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (failed, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (0, SubmissionState.Superseded));
		var provider = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://new", "https://new");
			},
			new ReconcileResult.SafeToResend()
		);

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Reconciles.Should().ContainSingle().Which.IdempotencyKey.Should().Be(failed.IdempotencyKey);
		provider.Writes.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldTellTheProviderAReissuedResendWouldGoOutUnderANewKey() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (_, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (0, SubmissionState.Unknown));
		var provider = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.NeedsReview("cannot confirm under a new key")
		);

		await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		provider.Reconciles.Should().ContainSingle().Which.ResendUnderNewKey.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldReconcileAPredecessorsWriteWithThatPublicationsRouteSnapshot() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (failed, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(
			db, (0, SubmissionState.Unknown)
		);
		// The failed publication wrote through connection A, under its own key; the
		// re-issue is now on B. Reconcile must ask A's connection, never B (spec N9).
		var earlier = await db.Publication.SingleAsync(p => p.Id == failed.PublicationId);
		earlier.DeliveryRoute = DeliveryRoute.Aggregator;
		earlier.AggregatorKind = AggregatorKind.Zernio;
		earlier.AggregatorConnectionId = Guid.NewGuid();
		earlier.AggregatorPostId = "z-post-old";
		var current = await db.Publication.SingleAsync(p => p.Id == fresh.PublicationId);
		current.DeliveryRoute = DeliveryRoute.Aggregator;
		current.AggregatorKind = AggregatorKind.Zernio;
		current.AggregatorConnectionId = Guid.NewGuid();
		await db.SaveChangesAsync();
		var provider = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://new", "https://new");
			},
			new ReconcileResult.SafeToResend()
		);

		await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		var lookup = provider.Reconciles.Should().ContainSingle().Subject;
		lookup.DeliveryRoute.Should().Be(DeliveryRoute.Aggregator);
		lookup.AggregatorKind.Should().Be(AggregatorKind.Zernio);
		lookup.AggregatorConnectionId.Should().Be(earlier.AggregatorConnectionId);
		lookup.AggregatorPostId.Should().Be("z-post-old");
		(lookup.AggregatorConnectionId != current.AggregatorConnectionId).Should().BeTrue(
			"the earlier publication's connection is reconciled, never this one's"
		);
	}

	[Fact]
	public async Task ItShouldReconcileAnAggregatedWriteOnItsOwnRouteEvenAfterTheAccountMovedToNative() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (failed, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(
			db, (0, SubmissionState.Unknown)
		);
		// The failed publication wrote through the aggregator; the page is native now.
		var earlier = await db.Publication.SingleAsync(p => p.Id == failed.PublicationId);
		earlier.DeliveryRoute = DeliveryRoute.Aggregator;
		earlier.AggregatorKind = AggregatorKind.Zernio;
		earlier.AggregatorConnectionId = Guid.NewGuid();
		await db.SaveChangesAsync();
		var sessions = FakeSessions.Opened();
		var provider = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://new", "https://new");
			},
			new ReconcileResult.SafeToResend()
		);

		await PublishPublicationJobHandlerSpec._NewHandler(db, provider, sessions).HandleAsync(
			PublishPublicationJobHandlerSpec._NewContext(
				new PublishPublicationPayload {
					PublicationId = fresh.PublicationId,
					IdempotencyKey = PublicationIdempotencyKey.For(fresh.PublicationId),
				}
			),
			CancellationToken.None
		);

		sessions.Routes.Should().Equal(
			[DeliveryRoute.Aggregator], "the earlier write is reconciled on the route that sent it"
		);
		provider.Reconciles.Should().ContainSingle().Which.DeliveryRoute.Should().Be(DeliveryRoute.Aggregator);
	}

	[Fact]
	public async Task ItShouldParkAReissuedPublicationForReviewWhenTheFailedWriteCannotBeConfirmed() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (_, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (0, SubmissionState.Unknown));
		var provider = new JournalingProvider(
			(_, _, _) => throw new InvalidOperationException("no write expected"),
			new ReconcileResult.NeedsReview("this provider cannot confirm whether the post went out")
		);

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Requests.Should().BeEmpty();
		var publication = await PublishPublicationJobHandlerSpec._ReloadAsync(db, fresh.PublicationId);
		publication.Status.Should().Be(PublicationStatus.Paused);
		publication.FailureCategory.Should().Be(PublicationFailureCategory.NeedsReview);
	}

	[Fact]
	public async Task ItShouldNotLookUpAFailedWriteThatWasProvablyRefused() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (_, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (0, SubmissionState.Rejected));
		var provider = new JournalingProvider(
			async (self, request, token) => {
				await self.BeginWriteAsync(request, 0, token);
				return new PublishResult.Published("at://new", "https://new");
			}
		);

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Reconciles.Should().BeEmpty();
		provider.Writes.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldContinueAReissuedThreadAfterTheSegmentTheFailedPublicationCreatedButNeverRecorded() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var (failed, fresh) = await PublishPublicationJobHandlerSpec._SeedReissueAsync(db, (1, SubmissionState.Unknown));
		await PublishPublicationJobHandlerSpec._AddFollowUpsAsync(db, fresh, "two", "three");
		// What re-issuing already carried over: segment 1 is recorded on the fresh row.
		db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = fresh.TenantId,
			PublicationId = fresh.PublicationId,
			SegmentPosition = 0,
			ExternalRecordId = "at://r/0",
			ExternalCid = "cid-0",
			ExternalUrl = "https://u/0",
		});
		await db.SaveChangesAsync();
		var found = new CompletedSegment(1, "at://r/old-1", "cid-old-1", "https://u/old-1");
		var provider = new JournalingProvider(
			async (self, request, token) => {
				request.CompletedSegments.Select(segment => segment.Position).Should().Equal(0, 1);
				await self.BeginWriteAsync(request, 2, token);
				await JournalingProvider.LandAsync(
					request, new CompletedSegment(2, "at://r/2", "cid-2", "https://u/2"), token
				);
				return new PublishResult.Published("at://r/0", "https://u/0");
			},
			new ReconcileResult.Found(found)
		);

		var outcome = await PublishPublicationJobHandlerSpec._RunAsync(db, provider, fresh);

		outcome.Should().BeOfType<JobOutcome.Success>();
		provider.Writes.Should().Be(1, "only the third segment is written");
		var lookup = provider.Reconciles.Should().ContainSingle().Subject;
		lookup.SegmentPosition.Should().Be(1);
		lookup.IdempotencyKey.Should().Be(failed.IdempotencyKey);
		lookup.ExpectedText.Should().Be("two");
		var stored = await db.PublicationSegmentResult
			.Where(result => result.PublicationId == fresh.PublicationId)
			.Select(result => result.SegmentPosition)
			.ToListAsync();
		stored.Order().Should().Equal(0, 1, 2);
	}

	// Lands the first N not-yet-completed segments through the progress callback
	// (like the real provider does), then ends with the configured outcome.
	private sealed class ThreadPublishProvider : ISocialPublishService {
		public bool IsSupported(SocialProvider provider, DeliveryRoute route) {
			return true;
		}

		private readonly int _LandBeforeFinishing;
		private readonly PublishResult _Final;

		public ThreadPublishProvider(int landBeforeFailing, PublishResult final) {
			this._LandBeforeFinishing = landBeforeFailing;
			this._Final = final;
		}

		public List<PublishRequest> Requests { get; } = [];

		public async Task<PublishResult> PublishAsync(
			PublishRequest request,
			CancellationToken cancellationToken
		) {
			this.Requests.Add(request);
			var next = request.CompletedSegments.Count;
			for (var landed = 0; landed < this._LandBeforeFinishing; landed++) {
				var position = next + landed;
				if (request.OnSegmentCompleted is not null) {
					await request.OnSegmentCompleted(
						new CompletedSegment(position, $"at://r/{position}", $"cid-{position}", $"https://u/{position}"),
						cancellationToken
					);
				}
			}

			return this._Final;
		}
	}

	private static class FakeSessions {
		public static FakeSocialSessionProvider Opened() {
			return new FakeSocialSessionProvider(
				new SocialSessionResult.Opened(
					new SocialSession("did:plc:x", "@h.test", "jwt-token", "https://pds.example")
				)
			);
		}

		public static FakeSocialSessionProvider AccountFailure(string cause) {
			return new FakeSocialSessionProvider(new SocialSessionResult.AccountFailure(cause));
		}
	}

	private sealed class FakeSocialSessionProvider : ISocialSessionProvider {
		private readonly SocialSessionResult _Result;

		public FakeSocialSessionProvider(SocialSessionResult result) {
			this._Result = result;
		}

		public int Opens { get; private set; }

		// The routes a caller asked for explicitly (a publication snapshot).
		public List<DeliveryRoute> Routes { get; } = [];

		public Task<SocialSessionResult> OpenSessionAsync(
			Guid socialAccountId,
			CancellationToken cancellationToken
		) {
			this.Opens++;
			return Task.FromResult(this._Result);
		}

		public Task<SocialSessionResult> OpenSessionForRouteAsync(
			Guid socialAccountId,
			DeliveryRoute route,
			CancellationToken cancellationToken
		) {
			this.Routes.Add(route);
			return Task.FromResult(this._Result);
		}
	}

	private sealed class FakePublishProvider : ISocialPublishService {
		private readonly PublishResult? _Result;
		private readonly bool _BeforeWrite;
		private readonly Guid? _KeyConnection;
		private readonly List<string> _Records = [];

		// keyConnection: the connection a real publisher read the key from.
		public FakePublishProvider(PublishResult? result, bool beforeWrite = false, Guid? keyConnection = null) {
			this._Result = result;
			this._BeforeWrite = beforeWrite;
			this._KeyConnection = keyConnection;
		}

		public List<PublishRequest> Requests { get; } = [];

		public bool Supported { get; init; } = true;

		public bool IsSupported(SocialProvider provider, DeliveryRoute route) {
			return this.Supported;
		}

		public IReadOnlyList<string> RemoteRecords { get { return this._Records; } }

		public async Task<PublishResult> PublishAsync(
			PublishRequest request,
			CancellationToken cancellationToken
		) {
			this.Requests.Add(request);

			if (this._Result is null) {
				throw new InvalidOperationException(
					"FakePublishProvider reached without a configured outcome."
				);
			}

			if (this._KeyConnection is { } connection) {
				request.OnAggregatorConnection?.Invoke(connection);
			}

			// A real provider journals the write first; tests opt in when they assert the
			// route snapshot that rides that commit.
			if (this._BeforeWrite && request.OnBeforeWrite is not null) {
				await request.OnBeforeWrite(0, cancellationToken);
			}

			if (this._Result is PublishResult.Published or PublishResult.AlreadyExistsTreatedAsPublished) {
				this._Records.Add(request.IdempotencyKey);
			}

			return this._Result;
		}
	}

	private sealed class RecordingAggregatorKeyStore : IAggregatorKeyStore {
		public List<(AggregatorKind Kind, Guid? ConnectionId, string? ProtectedKey, string Cause)> Flags { get; } = [];

		public Task<AggregatorKeyResult> GetAsync(
			AggregatorKind kind,
			Guid? connectionId,
			CancellationToken cancellationToken
		) {
			throw new InvalidOperationException("no key read expected in the publish job spec");
		}

		public Task FlagInvalidAsync(
			AggregatorKind kind,
			Guid? connectionId,
			string? protectedKey,
			string cause,
			CancellationToken cancellationToken
		) {
			this.Flags.Add((kind, connectionId, protectedKey, cause));
			return Task.CompletedTask;
		}
	}
}
