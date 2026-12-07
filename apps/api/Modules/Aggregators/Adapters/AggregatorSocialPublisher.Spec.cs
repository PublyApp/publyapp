using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Adapters;

// #2343: a Facebook post goes out through the organisation's own key, against the in-process
// fake aggregator only (no network). Each case seeds its own tenant on the shared database.
public sealed class AggregatorSocialPublisherSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AggregatorSocialPublisherSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldPublishWithTheOrganisationsKeyAndReturnThePlatformPost() {
		var (tenantId, key) = await this._SeedTenantWithKeyAsync();
		var fake = this._Fake();
		var before = fake.Posts.Count;
		var order = new List<string>();
		var request = AggregatorSocialPublisherSpec._Request(tenantId, "hello page", "idem-1") with {
			OnBeforeWrite = (_, _) => {
				order.Add($"before:{fake.Posts.Count}");
				return Task.CompletedTask;
			},
		};

		var result = await this._PublisherFor(tenantId).PublishAsync(request, CancellationToken.None);

		var published = result.Should().BeOfType<PublishResult.Published>().Subject;
		published.RecordUrl.Should().StartWith("https://facebook.example/");
		order.Should().Equal($"before:{before}");
		var post = fake.Posts.Single(p => p.IdempotencyKey == "idem-1");
		post.Body.Should().Contain("hello page").And.Contain("z-page-1").And.Contain("\"publishNow\":true")
			.And.Contain($"\"publicationId\":\"{request.PublicationId}\"");
		fake.Requests.Should().Contain(r => r.Path.EndsWith("/posts") && r.Key == key);
		published.ToString().Should().NotContain(key);
	}

	[Fact]
	public async Task ItShouldReportTheConnectionTheKeyCameFromBeforeTheWrite() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var publisher = this._PublisherFor(tenantId);
		var found = (AggregatorKeyResult.Found)await this._KeyStoreFor(tenantId).GetAsync(
			AggregatorKind.Zernio, null, CancellationToken.None
		);
		Guid? reported = null;
		var request = AggregatorSocialPublisherSpec._Request(tenantId, "hello", "idem-conn") with {
			OnAggregatorConnection = id => reported = id,
			AggregatorConnectionId = found.ConnectionId,
		};

		var result = await publisher.PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>();
		reported.Should().Be(found.ConnectionId);
	}

	[Fact]
	public async Task ItShouldReturnTheOriginalPostForARepeatedIdempotencyKey() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var request = AggregatorSocialPublisherSpec._Request(tenantId, "same", "idem-replay");

		var first = await this._PublisherFor(tenantId).PublishAsync(request, CancellationToken.None);
		var again = await this._PublisherFor(tenantId).PublishAsync(request, CancellationToken.None);

		first.Should().BeOfType<PublishResult.Published>();
		again.Should().BeEquivalentTo(first, options => options.RespectingRuntimeTypes());
	}

	[Fact]
	public async Task ItShouldKeepTheAggregatorPostIdOfAFirstAnswerAndOfAReplay() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var request = AggregatorSocialPublisherSpec._Request(tenantId, "same", "idem-id");

		var first = await this._PublisherFor(tenantId).PublishAsync(request, CancellationToken.None);
		var replay = await this._PublisherFor(tenantId).PublishAsync(request, CancellationToken.None);

		var id = first.Should().BeOfType<PublishResult.Published>().Subject.AggregatorPostId;
		id.Should().StartWith("post-");
		replay.Should().BeOfType<PublishResult.Published>().Which.AggregatorPostId.Should().Be(id);
	}

	[Fact]
	public async Task ItShouldNotReportAnEditedPostAsPublishedWhenTheKeyReplaysTheOriginal() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		await this._PublisherFor(tenantId).PublishAsync(
			AggregatorSocialPublisherSpec._Request(tenantId, "first text", "idem-edit"), CancellationToken.None
		);

		var result = await this._PublisherFor(tenantId).PublishAsync(
			AggregatorSocialPublisherSpec._Request(tenantId, "edited text", "idem-edit"), CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.ContentFailure>().Which.StatusExists.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldPublishWithItsOwnTenantsKeyAndNeverAnotherTenantsKey() {
		var (tenantA, keyA) = await this._SeedTenantWithKeyAsync();
		var (tenantB, keyB) = await this._SeedTenantWithKeyAsync();
		var fake = this._Fake();
		fake.Requests.Clear();

		var result = await this._PublisherFor(tenantB).PublishAsync(
			AggregatorSocialPublisherSpec._Request(tenantB, "from b", "idem-b"), CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.Published>();
		fake.Requests.Should().Contain(request => request.Key == keyB);
		fake.Requests.Should().NotContain(request => request.Key == keyA);
		// A's connection is untouched by B's publish.
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantA);
		var connectionA = await scope.ServiceProvider.GetRequiredService<AppDbContext>()
			.AggregatorConnection.SingleAsync(candidate => candidate.Kind == AggregatorKind.Zernio);
		connectionA.Status.Should().Be(AggregatorConnectionStatus.Active);
		connectionA.LastError.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldNeverSendWithoutAKey() {
		var keyless = await this._SeedTenantAsync();
		var fake = this._Fake();
		var posts = fake.Posts.Count;
		var wrote = false;

		var result = await this._PublisherFor(keyless).PublishAsync(
			AggregatorSocialPublisherSpec._Request(keyless, "x", "idem-none") with {
				OnBeforeWrite = (_, _) => {
					wrote = true;
					return Task.CompletedTask;
				},
			},
			CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.ConnectionFailure>()
			.Which.Cause.Should().Contain("no Zernio key");
		wrote.Should().BeFalse();
		fake.Posts.Count.Should().Be(posts);
	}

	[Fact]
	public async Task ItShouldRefuseImagesAndThreadsWithoutSendingAnything() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var posts = this._Fake().Posts.Count;
		var withImage = AggregatorSocialPublisherSpec._Request(tenantId, "x", "idem-img") with {
			Media = [new PublishMedia { Content = [1], ContentType = "image/png", WidthPx = 1, HeightPx = 1 }],
		};
		var thread = AggregatorSocialPublisherSpec._Request(tenantId, "x", "idem-thread") with { FollowUpSegments = ["more"] };

		(await this._PublisherFor(tenantId).PublishAsync(withImage, CancellationToken.None))
			.Should().BeOfType<PublishResult.ContentFailure>();
		(await this._PublisherFor(tenantId).PublishAsync(thread, CancellationToken.None))
			.Should().BeOfType<PublishResult.ContentFailure>();
		this._Fake().Posts.Count.Should().Be(posts);
	}

	[Fact]
	public async Task ItShouldRefuseARequestThatIsNotAggregated() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();

		var result = await this._PublisherFor(tenantId).PublishAsync(
			AggregatorSocialPublisherSpec._Request(tenantId, "x", "idem-native") with { AggregatorKind = null },
			CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.AccountFailure>().Which.Cause.Should().Contain("re-import");
	}

	[Fact]
	public async Task ItShouldAskTheUserToReplaceARejectedKeyAndNameTheKeyVersionItUsed() {
		var (tenantId, key) = await this._SeedTenantWithKeyAsync();
		this._Fake().ValidKeys.Clear();

		var result = await this._PublisherFor(tenantId).PublishAsync(
			AggregatorSocialPublisherSpec._Request(tenantId, "x", "idem-401"), CancellationToken.None
		);

		var failure = result.Should().BeOfType<PublishResult.ConnectionFailure>().Subject;
		failure.InvalidateKey.Should().BeTrue();
		failure.Cause.Should().Contain("key rejected").And.NotContain(key);
		// The job flags the connection from its snapshot; the publisher only names the key
		// version this call used (a rotation in flight must stay valid).
		failure.ProtectedKey.Should().NotBeNullOrEmpty().And.NotBe(key);
	}

	[Theory]
	[InlineData(401, "{}", typeof(PublishResult.ConnectionFailure))]
	[InlineData(402, "{}", typeof(PublishResult.ConnectionFailure))]
	[InlineData(403, "{\"code\":\"ACCOUNT_DISCONNECTED\"}", typeof(PublishResult.AccountFailure))]
	[InlineData(403, "{\"code\":\"PROFILE_OVER_LIMIT\"}", typeof(PublishResult.ConnectionFailure))]
	[InlineData(400, "{}", typeof(PublishResult.ContentFailure))]
	[InlineData(409, "{\"existingPostId\":\"p0\"}", typeof(PublishResult.ContentFailure))]
	[InlineData(409, "{\"code\":\"idempotency_conflict\",\"existingPostId\":\"p0\"}", typeof(PublishResult.Ambiguous))]
	[InlineData(429, "{}", typeof(PublishResult.TransientFailure))]
	[InlineData(503, "{}", typeof(PublishResult.Ambiguous))]
	[InlineData(207, "{\"post\":{\"_id\":\"p\",\"platforms\":[{\"status\":\"processing\"}]}}", typeof(PublishResult.Ambiguous))]
	public async Task ItShouldMapEachAggregatorAnswerToTheKindTheJobHandles(int status, string json, Type expected) {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var fake = this._Fake();
		fake.PostResponder = () => ((HttpStatusCode)status, json);
		try {
			var result = await this._PublisherFor(tenantId).PublishAsync(
				AggregatorSocialPublisherSpec._Request(tenantId, "x", $"idem-{status}"), CancellationToken.None
			);

			result.Should().BeOfType(expected);
		} finally {
			fake.PostResponder = null;
		}
	}

	[Fact]
	public async Task ItShouldResendUnderTheSameKeyInsideTheIdempotencyWindow() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();

		var result = await this._PublisherFor(tenantId).ReconcileAsync(
			AggregatorSocialPublisherSpec._Reconcile(tenantId, DateTime.UtcNow.AddMinutes(-30)),
			CancellationToken.None
		);

		// Zernio answers the original post for a repeated key, so no duplicate is possible.
		result.Should().BeOfType<ReconcileResult.SafeToResend>();
	}

	[Theory]
	[InlineData(false, 25)] // outside the 24 h window
	[InlineData(true, 1)] // a resend under a NEW key cannot be deduplicated
	public async Task ItShouldNeverAssumeAResendIsSafe(bool newKey, int ageHours) {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var request = AggregatorSocialPublisherSpec._Reconcile(
			tenantId, DateTime.UtcNow.AddHours(-ageHours)
		) with { ResendUnderNewKey = newKey };

		var result = await this._PublisherFor(tenantId).ReconcileAsync(request, CancellationToken.None);

		result.Should().BeOfType<ReconcileResult.NeedsReview>();
	}

	[Fact]
	public async Task ItShouldNotResendWhenAStoredPostIdMustBeReadBack() {
		var (tenantId, _) = await this._SeedTenantWithKeyAsync();
		var request = AggregatorSocialPublisherSpec._Reconcile(tenantId, DateTime.UtcNow) with {
			AggregatorPostId = "post-1",
		};

		var result = await this._PublisherFor(tenantId).ReconcileAsync(request, CancellationToken.None);

		result.Should().BeOfType<ReconcileResult.NeedsReview>();
	}

	[Fact]
	public async Task ItShouldNotResendAfterTheConnectionsKeyIsGone() {
		var keyless = await this._SeedTenantAsync();

		var result = await this._PublisherFor(keyless).ReconcileAsync(
			AggregatorSocialPublisherSpec._Reconcile(keyless, DateTime.UtcNow), CancellationToken.None
		);

		result.Should().BeOfType<ReconcileResult.NeedsReview>()
			.Which.Cause.Should().Contain("no Zernio key");
	}

	// The job's scope in miniature: one tenant-scoped scope, whose key store the publisher uses.
	private AggregatorSocialPublisher _PublisherFor(Guid tenantId) {
		return new AggregatorSocialPublisher(
			this._KeyStoreFor(tenantId),
			this._Fixture.Factory.Services.GetServices<IAggregatorAdapter>()
		);
	}

	private IAggregatorKeyStore _KeyStoreFor(Guid tenantId) {
		var scope = this._Fixture.Factory.Services.CreateScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
		return scope.ServiceProvider.GetRequiredService<IAggregatorKeyStore>();
	}

	private static PublishRequest _Request(Guid tenantId, string body, string idempotencyKey) {
		return new PublishRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = idempotencyKey,
			PostBody = body,
			ScheduledAtUtc = DateTime.UtcNow,
			Session = new SocialSession("z-page-1", "a-page", string.Empty, string.Empty),
			Provider = SocialProvider.Facebook,
			TenantId = tenantId,
			AggregatorKind = AggregatorKind.Zernio,
		};
	}

	private static ReconcileRequest _Reconcile(Guid tenantId, DateTime firstAttemptAtUtc) {
		return new ReconcileRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = "k",
			SegmentPosition = 0,
			Session = new SocialSession("z", "h", string.Empty, string.Empty),
			Provider = SocialProvider.Facebook,
			AggregatorKind = AggregatorKind.Zernio,
			TenantId = tenantId,
			FirstAttemptAtUtc = firstAttemptAtUtc,
		};
	}

	private FakeAggregatorServer _Fake() {
		return this._Fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>();
	}

	private async Task<Guid> _SeedTenantAsync() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await TenantTestHelper.SeedTenantAsync(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Aggregator Publish"
		);
	}

	private async Task<(Guid TenantId, string Key)> _SeedTenantWithKeyAsync() {
		var tenantId = await this._SeedTenantAsync();
		var key = $"sk_{Guid.NewGuid():N}{Guid.NewGuid():N}";
		this._Fake().ValidKeys.Add(key);
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
		var saved = await scope.ServiceProvider.GetRequiredService<AggregatorConnectionService>()
			.SaveAsync(AggregatorKind.Zernio, key, CancellationToken.None);
		saved.Should().BeOfType<SaveAggregatorKeyResult.Saved>();
		return (tenantId, key);
	}
}
