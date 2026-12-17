using System.Collections.Concurrent;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Jobs;

// Direct-invocation integration spec for the due-scan dispatch job (D3 Task 6).
// Real ephemeral Postgres; the enqueue seam is a recording fake IJobEnqueuer and
// Bluesky is NEVER contacted (no ISocialPublishService is even resolved here). Pins
// exactly-once keyed enqueue, the Scheduled -> InProgress transition, and the
// untouched rows around it.
public sealed class DispatchDuePostsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public DispatchDuePostsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}


	private static JobContext _NewContext() {
		return new JobContext {
			JobId = Guid.NewGuid(),
			JobType = DispatchDuePostsJob.JobKey,
			Payload = "{}",
			Attempts = 0,
			MaxAttempts = 3,
			LastError = null,
		};
	}

	private sealed record EnqueuedCall(
		Guid PublicationId,
		string PayloadKey,
		string? OptionsKey
	);

	private sealed class RecordingEnqueuer : IJobEnqueuer {
		public ConcurrentBag<EnqueuedCall> Calls { get; } = [];

		public Task<Guid> EnqueueAsync<TPayload>(
			JobDefinition<TPayload> definition,
			TPayload payload,
			EnqueueOptions? options = null,
			CancellationToken cancellationToken = default
		) {
			if (payload is PublishPublicationPayload publishPayload) {
				this.Calls.Add(new EnqueuedCall(
					publishPayload.PublicationId,
					publishPayload.IdempotencyKey,
					options?.IdempotencyKey
				));
			}

			return Task.FromResult(Guid.NewGuid());
		}
	}

	// Seeds a tenant + post + one account + one publication in the given status
	// at the given instant. Returns the persisted publication id.
	private static async Task<Guid> _SeedPublicationAsync(
		AppDbContext db,
		PublicationStatus status,
		DateTime scheduledAtUtc,
		TenantStatus tenantStatus = TenantStatus.Active,
		bool tenantDeleted = false
	) {
		var tenant = new Tenant {
			Name = $"due-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = tenantStatus,
			IsDeleted = tenantDeleted,
			MaxUsers = 10,
		};
		var user = new User {
			Email = $"due-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true,
		};
		db.Tenant.Add(tenant);
		db.User.Add(user);
		await db.SaveChangesAsync();

		var tenantId = tenant.GetRequiredId();
		var post = new Post {
			TenantId = tenantId,
			Body = "due scan probe",
			CreatedByUserId = user.GetRequiredId(),
		};
		var account = new SocialAccount {
			TenantId = tenantId,
			ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
			DisplayHandle = "@duespec.bsky.social",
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
			ScheduledAtUtc = scheduledAtUtc,
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = DispatchDuePostsSpec._PublicationIdempotencyKeyPlaceholder,
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();
		return publication.GetRequiredId();
	}

	private const string _PublicationIdempotencyKeyPlaceholder = "pending";

	private static DispatchDuePostsJob _NewJob(
		AppDbContext db,
		IJobEnqueuer enqueuer
	) {
		return new DispatchDuePostsJob(
			db,
			enqueuer,
			new PublicationStatusTransitionService(db)
		);
	}

	[Fact]
	public async Task ItShouldClaimOnlyPastDueScheduledRowsAndTransitionThem() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var pastDue = await DispatchDuePostsSpec._SeedPublicationAsync(
			db,
			PublicationStatus.Scheduled,
			DateTime.UtcNow.AddMinutes(-5)
		);
		var future = await DispatchDuePostsSpec._SeedPublicationAsync(
			db,
			PublicationStatus.Scheduled,
			DateTime.UtcNow.AddMinutes(30)
		);
		var inProgress = await DispatchDuePostsSpec._SeedPublicationAsync(
			db,
			PublicationStatus.InProgress,
			DateTime.UtcNow.AddMinutes(-10)
		);

		var enqueuer = new RecordingEnqueuer();
		var job = DispatchDuePostsSpec._NewJob(db, enqueuer);

		var outcome = await job.HandleAsync(DispatchDuePostsSpec._NewContext(), CancellationToken.None);

		outcome.Should().Be(JobOutcome.Succeeded);

		var calls = enqueuer.Calls.ToList();
		calls.Should().ContainSingle(
			"exactly one due row exists, so exactly one enqueue must happen"
		);
		calls[0].PublicationId.Should().Be(pastDue);
		calls[0].PayloadKey.Should().Be(
			PublicationIdempotencyKey.For(pastDue)
		);
		calls[0].OptionsKey.Should().Be(
			PublicationIdempotencyKey.For(pastDue),
			"the in-flight dedup key must ride EnqueueOptions too"
		);

		await using var verifyDb = this._Fixture.OpenDb();
		await verifyDb.Context.Entry(await verifyDb.Context.Publication.SingleAsync(
				p => p.Id == pastDue
			)).ReloadAsync();
		var claimedRow = await verifyDb.Context.Publication.SingleAsync(
			p => p.Id == pastDue
		);
		claimedRow.Status.Should().Be(
			PublicationStatus.InProgress,
			"claiming transitions the row to InProgress via the transition service"
		);

		await verifyDb.Context.Entry(await verifyDb.Context.Publication.SingleAsync(
				p => p.Id == future
			)).ReloadAsync();
		var untouchedFuture = await verifyDb.Context.Publication.SingleAsync(
			p => p.Id == future
		);
		untouchedFuture.Status.Should().Be(PublicationStatus.Scheduled);

		await verifyDb.Context.Entry(await verifyDb.Context.Publication.SingleAsync(
				p => p.Id == inProgress
			)).ReloadAsync();
		var untouchedInProgress = await verifyDb.Context.Publication.SingleAsync(
			p => p.Id == inProgress
		);
		untouchedInProgress.Status.Should().Be(PublicationStatus.InProgress);
		untouchedInProgress.Attempts.Should().Be(0);
	}

	[Fact]
	public async Task ItShouldSucceedWithoutWorkWhenNoRowIsPastDue() {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		_ = await DispatchDuePostsSpec._SeedPublicationAsync(
			db,
			PublicationStatus.Scheduled,
			DateTime.UtcNow.AddHours(2)
		);

		var enqueuer = new RecordingEnqueuer();
		var job = DispatchDuePostsSpec._NewJob(db, enqueuer);

		var outcome = await job.HandleAsync(DispatchDuePostsSpec._NewContext(), CancellationToken.None);

		outcome.Should().Be(JobOutcome.Succeeded);
		enqueuer.Calls.Should().BeEmpty("nothing is due");
	}

	[Theory]
	[InlineData(TenantStatus.Suspended, false)]
	[InlineData(TenantStatus.Active, true)]
	public async Task ItShouldPauseADuePublicationOfAnUnusableTenantInsteadOfEnqueuingIt(
		TenantStatus tenantStatus,
		bool tenantDeleted
	) {
		using var db = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var unusable = await DispatchDuePostsSpec._SeedPublicationAsync(
			db, PublicationStatus.Scheduled, DateTime.UtcNow.AddMinutes(-5), tenantStatus, tenantDeleted
		);
		var usable = await DispatchDuePostsSpec._SeedPublicationAsync(
			db, PublicationStatus.Scheduled, DateTime.UtcNow.AddMinutes(-5)
		);
		var enqueuer = new RecordingEnqueuer();

		var outcome = await DispatchDuePostsSpec._NewJob(db, enqueuer)
			.HandleAsync(DispatchDuePostsSpec._NewContext(), CancellationToken.None);

		outcome.Should().Be(JobOutcome.Succeeded);
		enqueuer.Calls.Select(c => c.PublicationId).Should().Contain(usable)
			.And.NotContain(unusable, "nothing is sent for an unusable organisation");

		await using var verifyDb = this._Fixture.OpenDb();
		var row = await verifyDb.Context.Publication.AsNoTracking().SingleAsync(p => p.Id == unusable);
		row.Status.Should().Be(
			PublicationStatus.Paused,
			"left Scheduled it would all go out at once after reactivation"
		);
		row.FailureReason.Should().Be(PublicationFailureReason.OrganisationUnusable);
		row.LastError.Should().BeNull();
	}
}
