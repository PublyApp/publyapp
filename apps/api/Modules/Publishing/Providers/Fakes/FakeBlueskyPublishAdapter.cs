using PublyApp.Api.Modules.SocialAccounts.Adapters;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Providers.Bluesky;

namespace PublyApp.Api.Modules.Publishing.Providers.Fakes;

/// <summary>
/// Test-only Bluesky delivery (plan D2 reconciliation 4, round-2 blocker fix):
/// answers every publish with success and a DETERMINISTIC record identity derived
/// from the publication's idempotency key — the same key contract production uses —
/// so a retried job recomputes the same record/URL instead of minting a second one.
/// Registered ONLY when PUBLISHING_FAKE_PROVIDER=true on a Development/Testing host;
/// Production refuses the flag entirely (fail closed in
/// <see cref="FakePublishingProviderEnabled.IsEnabled"/>). Never ships fixture data,
/// never contacts a PDS.
/// </summary>
public sealed class FakeBlueskyPublishAdapter : ISocialPublisher {
	// Same collection constant the real provider writes; kept literal here so the
	// fake has no dependency on the real client's HTTP surface.
	private const string _Collection = "app.bsky.feed.post";

	private static readonly System.Collections.Concurrent.ConcurrentQueue<RecordedPublish> _Recorded = new();

	/// <summary>Every publish the fake received, oldest first (images in order).</summary>
	public static IReadOnlyList<RecordedPublish> Recorded {
		get { return FakeBlueskyPublishAdapter._Recorded.ToArray(); }
	}

	public static void ClearRecorded() {
		FakeBlueskyPublishAdapter._Recorded.Clear();
	}

	/// <summary>Bluesky, plus every network that has no fake of its own (Discord).</summary>
	public IReadOnlySet<SocialProvider> Networks { get; } =
		new HashSet<SocialProvider> { SocialProvider.Bluesky, SocialProvider.DiscordWebhook };

	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult<ReconcileResult>(
			new ReconcileResult.NeedsReview("this provider cannot confirm whether the post went out")
		);
	}

	public sealed record RecordedImage(string ContentType, string? AltText, int SizeBytes);

	public sealed record RecordedPublish(
		string IdempotencyKey,
		IReadOnlyList<RecordedImage> Images,
		// The images of each follow-up, aligned with the follow-up segments (#2181).
		IReadOnlyList<IReadOnlyList<RecordedImage>>? FollowUpImages = null
	);

	public async Task<PublishResult> PublishAsync(
		PublishRequest request,
		CancellationToken cancellationToken
	) {
		FakeBlueskyPublishAdapter._Recorded.Enqueue(
			new RecordedPublish(
				request.IdempotencyKey,
				request.Media
					.Select(media => new RecordedImage(media.ContentType, media.AltText, media.Content.Length))
					.ToList(),
				request.FollowUpMedia
					.Select(set => (IReadOnlyList<RecordedImage>)set
						.Select(media => new RecordedImage(media.ContentType, media.AltText, media.Content.Length))
						.ToList())
					.ToList()
			)
		);
		var did = request.Session.Did;
		var segmentCount = request.FollowUpSegments.Count + 1;
		var completed = request.CompletedSegments.Select(segment => segment.Position).ToHashSet();
		PublishResult rootResult = new PublishResult.ContentFailure("no root segment");
		for (var position = 0; position < segmentCount; position++) {
			var rkey = BlueskySocialAdapter.RecordKey(request.IdempotencyKey, position);
			var recordId = $"at://{did}/{FakeBlueskyPublishAdapter._Collection}/{rkey}";
			var url = $"https://bsky.app/role/{did}/post/{rkey}";
			if (position == 0) {
				rootResult = new PublishResult.Published(recordId, url);
			}

			if (segmentCount > 1 && !completed.Contains(position)
				&& request.OnSegmentCompleted is not null) {
				await request.OnSegmentCompleted(
					new CompletedSegment(position, recordId, $"fake-cid-{rkey}", url),
					cancellationToken
				);
			}
		}

		return rootResult;
	}
}

public static partial class FakePublishingProviderEnabled {
	public static bool IsEnabled() {
		// Fail closed on every ambiguous host: allow only Development/Testing
		// explicitly. An UNSET ASPNETCORE_ENVIRONMENT resolves to Production already
		// (AppEnvironment host classification), but do not lean on that here.
		if (
			!PublyApp.Api.Lib.AppEnvironment.IsProbeAllowedHostEnvironment()
		) {
			return false;
		}

		return FakePublishingProviderEnabled._GetOptionalBool(
			"PUBLISHING_FAKE_PROVIDER",
			defaultValue: false
		);
	}

	// Reads the flag BEFORE AppEnvironment.Initialize() runs (ServiceRegistration
	// executes during builder composition), so it cannot call AppEnvironment itself;
	// it shares EnvironmentBool's value contract instead, so `1` and `true` mean the
	// same thing here and in the validated runtime settings. The knob deliberately
	// stays out of that set so it can never leak into a real deployment surface.
	private static bool _GetOptionalBool(string name, bool defaultValue) {
		var value = Environment.GetEnvironmentVariable(name);

		if (string.IsNullOrWhiteSpace(value)) {
			return defaultValue;
		}

		return PublyApp.Api.Lib.EnvironmentBool.TryParse(value, out var parsed)
			? parsed
			: defaultValue;
	}
}
