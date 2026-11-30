using System.Security.Cryptography;
using System.Text;

using PublyApp.Api.Modules.SocialAccounts.Adapters;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Providers.Mastodon;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Providers.Fakes;

/// <summary>
/// Test-only Mastodon / Pixelfed delivery (#2186), the sibling of
/// <see cref="FakeBlueskyPublishAdapter"/>: answers every publish with success and a
/// DETERMINISTIC status identity derived from the per-segment idempotency key (the same
/// <see cref="MastodonSocialAdapter.SegmentKey"/> contract production sends to the
/// instance), so a retried job recomputes the same status instead of minting a second one.
/// It records what the real provider would have put on the wire (visibility, images,
/// segment texts) so an e2e or spec can assert on it. Registered as the Mastodon and Pixelfed
/// publisher under the same <c>PUBLISHING_FAKE_PROVIDER=true</c> gate as the Bluesky fake
/// (Development/Testing hosts only); never contacts an instance.
/// </summary>
public sealed class FakeMastodonPublishAdapter : ISocialPublisher {
	private const string _Host = "https://mastodon.fake.test";

	private static readonly System.Collections.Concurrent.ConcurrentQueue<RecordedPublish> _Recorded = new();

	/// <summary>Every publish the fake received, oldest first.</summary>
	public static IReadOnlyList<RecordedPublish> Recorded {
		get { return FakeMastodonPublishAdapter._Recorded.ToArray(); }
	}

	public static void ClearRecorded() {
		FakeMastodonPublishAdapter._Recorded.Clear();
	}

	public IReadOnlySet<SocialProvider> Networks { get; } =
		new HashSet<SocialProvider> { SocialProvider.Mastodon, SocialProvider.Pixelfed };

	// Mastodon's own reconcile rule (the 50 min window), so the e2e does not silently inherit
	// a "cannot confirm" answer for a network whose real adapter overrides it.
	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult(MastodonSocialAdapter.Reconcile(request));
	}

	public sealed record RecordedImage(string ContentType, string? AltText, int SizeBytes);

	public sealed record RecordedPublish(
		string IdempotencyKey,
		SocialProvider Provider,
		string Visibility,
		IReadOnlyList<string> Texts,
		IReadOnlyList<RecordedImage> Images
	);

	public async Task<PublishResult> PublishAsync(
		PublishRequest request,
		CancellationToken cancellationToken
	) {
		// Same refusal the real delivery makes, so an e2e of a Pixelfed post without an
		// image sees the real failure rather than a fake success.
		// Only the root carries the image, so a thread resumed after its root is not asked again.
		var rootDone = request.CompletedSegments.Any(segment => segment.Position == 0);
		if (request.Provider == SocialProvider.Pixelfed && request.Media.Count == 0 && !rootDone) {
			return new PublishResult.ContentFailure("Pixelfed posts need at least one image");
		}

		var texts = new List<string>(request.FollowUpSegments.Count + 1) { request.PostBody };
		texts.AddRange(request.FollowUpSegments);
		FakeMastodonPublishAdapter._Recorded.Enqueue(
			new RecordedPublish(
				request.IdempotencyKey,
				request.Provider,
				SocialAccountWire.FormatVisibility(request.Visibility),
				texts,
				request.Media
					.Select(media => new RecordedImage(media.ContentType, media.AltText, media.Content.Length))
					.ToList()
			)
		);

		var completed = request.CompletedSegments.Select(segment => segment.Position).ToHashSet();
		PublishResult rootResult = new PublishResult.ContentFailure("no root segment");
		for (var position = 0; position < texts.Count; position++) {
			var id = FakeMastodonPublishAdapter._StatusId(
				MastodonSocialAdapter.SegmentKey(request.IdempotencyKey, position)
			);
			var url = $"{FakeMastodonPublishAdapter._Host}/@e2e/{id}";
			if (position == 0) {
				rootResult = new PublishResult.Published(id, url);
			}

			if (!completed.Contains(position) && request.OnBeforeWrite is not null) {
				await request.OnBeforeWrite(position, cancellationToken);
			}

			if (texts.Count > 1 && !completed.Contains(position) && request.OnSegmentCompleted is not null) {
				await request.OnSegmentCompleted(
					new CompletedSegment(position, id, string.Empty, url),
					cancellationToken
				);
			}
		}

		return rootResult;
	}

	// A numeric-looking id like a Mastodon snowflake, stable for one key.
	private static string _StatusId(string segmentKey) {
		var hash = SHA256.HashData(Encoding.UTF8.GetBytes(segmentKey));
		return "1" + Convert.ToHexString(hash, 0, 8).ToLowerInvariant();
	}
}
