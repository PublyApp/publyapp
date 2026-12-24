using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Adapters;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.Publishing.Services;

/// <summary>
/// #2511 review (medium), #2528: the service the publish job calls is
/// <see cref="SocialPublishService"/>. Its whole job is to pick the adapter the registry
/// holds for the request's network, so these cases drive both operations through the public
/// methods and assert the network the registry was asked for AND the exact adapter called —
/// a rename that broke DI or argument forwarding fails here.
/// </summary>
public sealed class SocialPublishServiceSpec(ApiFixture fixture) : IClassFixture<ApiFixture> {
	[Fact]
	public async Task ItShouldBeWhatTheHostResolvesForThePublishJobAndRouteFediverseNetworksToMastodon() {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();

		var service = scope.ServiceProvider.GetRequiredService<ISocialPublishService>();
		var registry = scope.ServiceProvider.GetRequiredService<ISocialAdapterRegistry>();

		service.Should().BeOfType<SocialPublishService>();
		registry.Publisher(SocialProvider.Pixelfed).Should()
			.BeSameAs(registry.Publisher(SocialProvider.Mastodon));
		scope.ServiceProvider.GetRequiredService<PublishPublicationJobHandler>();
	}

	[Fact]
	public async Task ItShouldPublishThroughTheAdapterRegisteredForTheRequestNetwork() {
		var registry = new RecordingRegistry();
		var service = new SocialPublishService(registry, new UnusedAggregatedPublisher());
		var request = SocialPublishServiceSpec._PublishRequest(SocialProvider.Mastodon);

		var result = await service.PublishAsync(request, CancellationToken.None);

		registry.RequestedNetworks.Should().Equal(SocialProvider.Mastodon);
		registry.Recording.PublishRequests.Should().ContainSingle().Which.Should().BeSameAs(request);
		result.Should().BeOfType<PublishResult.Published>()
			.Which.RecordId.Should().Be("mastodon-record");
	}

	[Fact]
	public async Task ItShouldReconcileThroughTheAdapterRegisteredForTheRequestNetwork() {
		var registry = new RecordingRegistry();
		var service = new SocialPublishService(registry, new UnusedAggregatedPublisher());
		var request = SocialPublishServiceSpec._ReconcileRequest(SocialProvider.Pixelfed);

		var result = await service.ReconcileAsync(request, CancellationToken.None);

		registry.RequestedNetworks.Should().Equal(SocialProvider.Pixelfed);
		registry.Recording.ReconcileRequests.Should().ContainSingle().Which.Should().BeSameAs(request);
		result.Should().BeOfType<ReconcileResult.SafeToResend>();
	}

	[Fact]
	public async Task ItShouldAnswerNotSupportedForAnUnservedNetworkWithoutThrowing() {
		var registry = new RecordingRegistry();
		var service = new SocialPublishService(registry, new UnusedAggregatedPublisher());

		var result = await service.PublishAsync(
			SocialPublishServiceSpec._PublishRequest(SocialProvider.Facebook),
			CancellationToken.None
		);
		var reconcile = await service.ReconcileAsync(
			SocialPublishServiceSpec._ReconcileRequest(SocialProvider.Facebook),
			CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.NotSupported>();
		reconcile.Should().BeOfType<ReconcileResult.NeedsReview>();
		registry.RequestedNetworks.Should().BeEmpty("no publisher is looked up for a network none serves");
	}

	[Theory]
	[InlineData(SocialProvider.Mastodon, DeliveryRoute.Native, true)]
	[InlineData(SocialProvider.Facebook, DeliveryRoute.Native, false)]
	[InlineData(SocialProvider.Instagram, DeliveryRoute.Native, false)]
	[InlineData(SocialProvider.Facebook, DeliveryRoute.Aggregator, true)]
	public void ItShouldSayWhetherTheNetworkCanBeServedOnTheRoute(
		SocialProvider provider, DeliveryRoute route, bool expected
	) {
		var service = new SocialPublishService(new RecordingRegistry(), new UnusedAggregatedPublisher());

		service.IsSupported(provider, route).Should().Be(expected);
	}

	[Fact]
	public async Task ItShouldNotServeFacebookOrInstagramNativelyInTheRealHost() {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();

		var registry = scope.ServiceProvider.GetRequiredService<ISocialAdapterRegistry>();

		registry.Supports(SocialProvider.Facebook).Should().BeFalse();
		registry.Supports(SocialProvider.Instagram).Should().BeFalse();
		registry.Supports(SocialProvider.Mastodon).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldSendAnAggregatedWriteToTheAggregatedPublisherNeverToTheNativeOne() {
		var registry = new RecordingRegistry();
		var aggregated = new RecordingAggregated();
		var service = new SocialPublishService(registry, aggregated);

		await service.PublishAsync(
			SocialPublishServiceSpec._PublishRequest(SocialProvider.Facebook) with {
				DeliveryRoute = DeliveryRoute.Aggregator,
			},
			CancellationToken.None
		);
		await service.ReconcileAsync(
			SocialPublishServiceSpec._ReconcileRequest(SocialProvider.Facebook) with {
				DeliveryRoute = DeliveryRoute.Aggregator,
			},
			CancellationToken.None
		);

		aggregated.Calls.Should().Equal("publish", "reconcile");
		registry.RequestedNetworks.Should().BeEmpty();
	}

	private static PublishRequest _PublishRequest(SocialProvider provider) {
		return new PublishRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = "routing-adapter-key",
			PostBody = "hello",
			ScheduledAtUtc = DateTime.UtcNow,
			Session = new SocialSession("did:plc:routing", "@routing.example", "jwt", "https://pds.test"),
			Provider = provider,
		};
	}

	private static ReconcileRequest _ReconcileRequest(SocialProvider provider) {
		return new ReconcileRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = "routing-adapter-key",
			SegmentPosition = 0,
			Session = new SocialSession("did:plc:routing", "@routing.example", "jwt", "https://pds.test"),
			Provider = provider,
			FirstAttemptAtUtc = DateTime.UtcNow,
		};
	}

	private sealed class RecordingAggregated : IAggregatedPublisher {
		public List<string> Calls { get; } = [];

		public Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken) {
			this.Calls.Add("publish");
			return Task.FromResult<PublishResult>(new PublishResult.Published("agg", "https://agg.test"));
		}

		public Task<ReconcileResult> ReconcileAsync(ReconcileRequest request, CancellationToken cancellationToken) {
			this.Calls.Add("reconcile");
			return Task.FromResult<ReconcileResult>(new ReconcileResult.SafeToResend());
		}

		public Task<PublishResult> ReadStatusAsync(
			AggregatorKind kind, Guid connectionId, string aggregatorPostId, CancellationToken cancellationToken
		) {
			throw new InvalidOperationException("routing a publish never reads a status");
		}
	}

	private sealed class RecordingRegistry : ISocialAdapterRegistry {
		public RecordingPublisher Recording { get; } = new();

		public List<SocialProvider> RequestedNetworks { get; } = [];

		public bool Supports(SocialProvider network) {
			return network is SocialProvider.Mastodon or SocialProvider.Pixelfed;
		}

		public ISocialPublisher Publisher(SocialProvider network) {
			if (!this.Supports(network)) {
				throw new UnsupportedNetworkException(network, "publisher");
			}

			this.RequestedNetworks.Add(network);
			return this.Recording;
		}
	}

	private sealed class RecordingPublisher : ISocialPublisher {
		public IReadOnlySet<SocialProvider> Networks { get; } =
			new HashSet<SocialProvider> { SocialProvider.Mastodon, SocialProvider.Pixelfed };

		public List<PublishRequest> PublishRequests { get; } = [];

		public List<ReconcileRequest> ReconcileRequests { get; } = [];

		public Task<PublishResult> PublishAsync(
			PublishRequest request,
			CancellationToken cancellationToken
		) {
			this.PublishRequests.Add(request);
			return Task.FromResult<PublishResult>(
				new PublishResult.Published("mastodon-record", "https://m.example/@routing/1")
			);
		}

		public Task<ReconcileResult> ReconcileAsync(
			ReconcileRequest request,
			CancellationToken cancellationToken
		) {
			this.ReconcileRequests.Add(request);
			return Task.FromResult<ReconcileResult>(new ReconcileResult.SafeToResend());
		}
	}
}
