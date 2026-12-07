using System.Net;
using System.Text;
using System.Text.Json;

using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Providers.Capabilities;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

using Xunit;

namespace PublyApp.Api.Modules.SocialAccounts.Providers.Mastodon;

// Contract spec over a recording fake HTTP handler: no Mastodon instance is ever
// contacted. Pins the wire shape (statuses, async media, Idempotency-Key, reply
// chain) and the failure classification.
public sealed class MastodonSocialAdapterSpec {
	private const string _Host = "https://social.example";
	private const string _Token = "tok-secret-123";
	private static readonly string _Key = PublicationIdempotencyKey.For(Guid.NewGuid());

	[Fact]
	public void ItShouldExposeItsNetworksAsAnImmutableSet() {
		var adapter = MastodonSocialAdapterSpec._Provider(
			new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("1"))
		);

		adapter.Networks.Should().BeEquivalentTo([
			SocialProvider.Mastodon,
			SocialProvider.Pixelfed,
		]);
		var mutable = (ISet<SocialProvider>)adapter.Networks;
		var add = () => mutable.Add(SocialProvider.Bluesky);
		add.Should().Throw<NotSupportedException>(
			"a caller must not be able to mutate the static network set"
		);
		adapter.Networks.Should().HaveCount(2);
	}

	private static PublishRequest _Request() {
		return new PublishRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = MastodonSocialAdapterSpec._Key,
			PostBody = "hello fediverse",
			ScheduledAtUtc = DateTime.UtcNow,
			Provider = SocialProvider.Mastodon,
			Session = new SocialSession("1@social.example", "me@social.example", MastodonSocialAdapterSpec._Token, MastodonSocialAdapterSpec._Host),
		};
	}

	private static MastodonSocialAdapter _Provider(HttpMessageHandler handler) {
		var services = new ServiceCollection();
		services.AddHttpClient(MastodonHostGuard.HttpClientName)
			.ConfigurePrimaryHttpMessageHandler(() => handler);
		var factory = services.BuildServiceProvider().GetRequiredService<IHttpClientFactory>();
		return new MastodonSocialAdapter(factory, TimeSpan.Zero, 3);
	}

	private static HttpResponseMessage _Status(string id) {
		return JsonHttpResponse.Create(
			200, $$"""{"id":"{{id}}","url":"https://social.example/@me/{{id}}"}"""
		);
	}

	private static bool _IsStatus(HttpRequestMessage request) {
		return request.RequestUri?.AbsolutePath == "/api/v1/statuses";
	}

	private static JsonElement _Body(RecordingHandler handler, int index) {
		return JsonElement.Parse(handler.Bodies[index]);
	}

	private static PublishMedia _Media(string? alt) {
		return new PublishMedia {
			Content = TestImages.Png(40, 30),
			ContentType = "image/png",
			AltText = alt,
			WidthPx = 40,
			HeightPx = 30,
		};
	}

	[Fact]
	public async Task ItShouldPostTheStatusWithBearerTokenAndIdempotencyKey() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("111"));
		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		var published = result.Should().BeOfType<PublishResult.Published>().Subject;
		published.RecordId.Should().Be("111");
		published.RecordUrl.Should().Be("https://social.example/@me/111");
		handler.Requests.Should().HaveCount(1);
		var request = handler.Requests[0];
		request.RequestUri?.ToString().Should().Be("https://social.example/api/v1/statuses");
		request.Headers.Authorization?.ToString().Should().Be($"Bearer {MastodonSocialAdapterSpec._Token}");
		request.Headers.GetValues("Idempotency-Key").Should().Equal(MastodonSocialAdapterSpec._Key);
		var body = MastodonSocialAdapterSpec._Body(handler, 0);
		body.GetProperty("status").GetString().Should().Be("hello fediverse");
		body.GetProperty("visibility").GetString().Should().Be("public");
		body.TryGetProperty("in_reply_to_id", out _).Should().BeFalse();
		body.TryGetProperty("media_ids", out _).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldUploadFourImagesWithAltTextThenAttachTheirIdsInOrder() {
		var uploads = 0;
		var handler = new RecordingHandler(request => {
			if (request.RequestUri?.AbsolutePath == "/api/v2/media") {
				uploads += 1;
				return JsonHttpResponse.Create(200, $$"""{"id":"m{{uploads}}","url":"https://cdn/m{{uploads}}.png"}""");
			}

			return MastodonSocialAdapterSpec._Status("111");
		});
		var request = MastodonSocialAdapterSpec._Request() with {
			Media = [
				MastodonSocialAdapterSpec._Media("alt one"),
				MastodonSocialAdapterSpec._Media("alt two"),
				MastodonSocialAdapterSpec._Media(null),
				MastodonSocialAdapterSpec._Media("alt four"),
			],
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>();
		handler.Requests.Select(r => r.RequestUri?.AbsolutePath).Should().Equal(
			"/api/v2/media", "/api/v2/media", "/api/v2/media", "/api/v2/media", "/api/v1/statuses"
		);
		handler.Bodies[0].Should().Contain("alt one");
		handler.Bodies[1].Should().Contain("alt two");
		handler.Bodies[2].Should().NotContain("name=description");
		handler.Bodies[3].Should().Contain("alt four");
		MastodonSocialAdapterSpec._Body(handler, 4).GetProperty("media_ids")
			.EnumerateArray().Select(id => id.GetString()).Should().Equal("m1", "m2", "m3", "m4");
	}

	[Fact]
	public async Task ItShouldPollAnAcceptedMediaUploadUntilItHasAUrl() {
		var polls = 0;
		var handler = new RecordingHandler(request => {
			if (request.RequestUri?.AbsolutePath == "/api/v2/media") {
				return JsonHttpResponse.Create(202, """{"id":"m1","url":null}""");
			}

			if (request.RequestUri?.AbsolutePath == "/api/v1/media/m1") {
				polls += 1;
				return polls < 3
					? JsonHttpResponse.Create(206, """{"id":"m1","url":null}""")
					: JsonHttpResponse.Create(200, """{"id":"m1","url":"https://cdn/m1.png"}""");
			}

			return MastodonSocialAdapterSpec._Status("111");
		});
		var request = MastodonSocialAdapterSpec._Request() with { Media = [MastodonSocialAdapterSpec._Media("a")] };

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>();
		polls.Should().Be(3);
	}

	[Fact]
	public async Task ItShouldTreatAMediaUploadThatNeverFinishesAsTransient() {
		var handler = new RecordingHandler(request => request.RequestUri?.AbsolutePath == "/api/v2/media"
			? JsonHttpResponse.Create(202, """{"id":"m1","url":null}""")
			: JsonHttpResponse.Create(206, """{"id":"m1","url":null}"""));
		var request = MastodonSocialAdapterSpec._Request() with { Media = [MastodonSocialAdapterSpec._Media("a")] };

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.TransientFailure>().Which.Cause.Should().Contain("still processing image 1");
		handler.Requests.Should().NotContain(r => MastodonSocialAdapterSpec._IsStatus(r));
	}

	[Fact]
	public async Task ItShouldRefuseMoreImagesThanTheInstanceAdvertises() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("1"));
		var capability = ProviderCapabilityRegistry.Mastodon with { MaxImages = 1 };
		var request = MastodonSocialAdapterSpec._Request() with {
			Capability = capability,
			Media = [MastodonSocialAdapterSpec._Media("a"), MastodonSocialAdapterSpec._Media("b")],
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.ContentFailure>();
		handler.Requests.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldChainAThreadWithInReplyToAndPerSegmentKeys() {
		var created = 0;
		var handler = new RecordingHandler(_ => {
			created += 1;
			return MastodonSocialAdapterSpec._Status($"s{created}");
		});
		var progress = new List<CompletedSegment>();
		var request = MastodonSocialAdapterSpec._Request() with {
			FollowUpSegments = ["second", "third"],
			OnSegmentCompleted = (segment, _) => {
				progress.Add(segment);
				return Task.CompletedTask;
			},
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>().Which.RecordId.Should().Be("s1");
		MastodonSocialAdapterSpec._Body(handler, 1).GetProperty("in_reply_to_id").GetString().Should().Be("s1");
		MastodonSocialAdapterSpec._Body(handler, 2).GetProperty("in_reply_to_id").GetString().Should().Be("s2");
		handler.Requests.Select(r => r.Headers.GetValues("Idempotency-Key").Single()).Should().Equal(
			MastodonSocialAdapterSpec._Key, $"{MastodonSocialAdapterSpec._Key}-s1", $"{MastodonSocialAdapterSpec._Key}-s2"
		);
		progress.Select(p => p.Position).Should().Equal(0, 1, 2);
		progress.Select(p => p.RecordId).Should().Equal("s1", "s2", "s3");
	}

	[Fact]
	public async Task ItShouldResumeAThreadAfterTheLastStoredSegmentWithoutRepublishing() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("s3"));
		var request = MastodonSocialAdapterSpec._Request() with {
			Media = [MastodonSocialAdapterSpec._Media("a")],
			FollowUpSegments = ["second", "third"],
			CompletedSegments = [
				new CompletedSegment(0, "s1", string.Empty, "https://social.example/@me/s1"),
				new CompletedSegment(1, "s2", string.Empty, "https://social.example/@me/s2"),
			],
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		handler.Requests.Should().HaveCount(1, "stored segments and their images are never sent again");
		MastodonSocialAdapterSpec._Body(handler, 0).GetProperty("in_reply_to_id").GetString().Should().Be("s2");
		MastodonSocialAdapterSpec._Body(handler, 0).GetProperty("status").GetString().Should().Be("third");
		// A resumed chain reports the identity of its root, like a fresh one.
		result.Should().BeOfType<PublishResult.Published>().Which.RecordId.Should().Be("s1");
	}

	[Fact]
	public async Task ItShouldReuseTheSameIdempotencyKeyWhenRetryingAfterAnAmbiguousFailure() {
		var attempt = 0;
		var handler = new RecordingHandler(_ => {
			attempt += 1;
			return attempt == 1
				? JsonHttpResponse.Create(502, """{"error":"bad gateway"}""")
				: MastodonSocialAdapterSpec._Status("111");
		});
		var provider = MastodonSocialAdapterSpec._Provider(handler);

		var first = await provider.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);
		var second = await provider.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		first.Should().BeOfType<PublishResult.Ambiguous>();
		second.Should().BeOfType<PublishResult.Published>();
		handler.Requests.Select(r => r.Headers.GetValues("Idempotency-Key").Single()).Distinct()
			.Should().Equal(MastodonSocialAdapterSpec._Key);
	}

	[Theory]
	[InlineData(401)]
	[InlineData(403)]
	public async Task ItShouldMapAuthRefusalsToAnAccountFailureWithoutTheToken(int status) {
		var handler = new RecordingHandler(_ => JsonHttpResponse.Create(status, """{"error":"The access token is invalid"}"""));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		var failure = result.Should().BeOfType<PublishResult.AccountFailure>().Subject;
		failure.Cause.Should().NotContain(MastodonSocialAdapterSpec._Token);
	}

	// #2186: the cause is persisted on the publication and shown to the user, so a body that
	// echoes the credential back (a proxy reflecting the Authorization header) must be scrubbed
	// on every failure class, not just the one the happy-path spec covers.
	[Theory]
	[InlineData(401, "Invalid credentials: Authorization: Bearer {token}")]
	[InlineData(403, """{"access_token":"{token}"}""")]
	[InlineData(422, "bad request ?access_token={token}&x=1")]
	[InlineData(429, "rate limited for token={token}")]
	[InlineData(503, "gateway echoed Bearer {token}")]
	[InlineData(400, "Invalid token '{token}' rejected")]
	public async Task ItShouldScrubTheCredentialFromAnErrorBodyOnEveryFailureClass(int status, string template) {
		var body = template.Replace("{token}", MastodonSocialAdapterSpec._Token, StringComparison.Ordinal);
		var json = JsonSerializer.Serialize(new { error = body });
		var handler = new RecordingHandler(_ => JsonHttpResponse.Create(status, json));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		var cause = result switch {
			PublishResult.AccountFailure failure => failure.Cause,
			PublishResult.ContentFailure failure => failure.Cause,
			PublishResult.TransientFailure failure => failure.Cause,
			PublishResult.Ambiguous failure => failure.Cause,
			_ => throw new InvalidOperationException($"unexpected {result.GetType().Name}"),
		};
		cause.Should().NotContain(MastodonSocialAdapterSpec._Token);
	}

	[Fact]
	public async Task ItShouldScrubTheCredentialFromATransportErrorMessage() {
		var handler = new RecordingHandler(_ => throw new HttpRequestException($"reset while sending Bearer {MastodonSocialAdapterSpec._Token}"));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Ambiguous>().Which.Cause.Should().NotContain(MastodonSocialAdapterSpec._Token);
	}

	[Theory]
	[InlineData(SocialPostVisibility.Public, "public")]
	[InlineData(SocialPostVisibility.Unlisted, "unlisted")]
	[InlineData(SocialPostVisibility.Private, "private")]
	public async Task ItShouldPostWithTheRequestedVisibilityOnEverySegmentOfAThread(SocialPostVisibility visibility, string wire) {
		var counter = 0;
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status($"s{++counter}"));
		var request = MastodonSocialAdapterSpec._Request() with {
			Visibility = visibility,
			FollowUpSegments = ["second"],
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>();
		MastodonSocialAdapterSpec._Body(handler, 0).GetProperty("visibility").GetString().Should().Be(wire);
		MastodonSocialAdapterSpec._Body(handler, 1).GetProperty("visibility").GetString().Should().Be(wire);
	}

	[Fact]
	public async Task ItShouldKeepPostingPubliclyWhenNoVisibilityIsSet() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("1"));

		await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		MastodonSocialAdapterSpec._Body(handler, 0).GetProperty("visibility").GetString().Should().Be("public");
	}

	[Fact]
	public async Task ItShouldMapAnUnprocessableStatusToAContentFailureWithTheInstancesReason() {
		var handler = new RecordingHandler(_ => JsonHttpResponse.Create(422, """{"error":"Validation failed: Text character limit of 500 exceeded"}"""));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.ContentFailure>().Which.Cause.Should().Contain("character limit of 500");
	}

	[Fact]
	public async Task ItShouldMapRateLimitingToTransientHonoringRetryAfter() {
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(429, """{"error":"Too many requests"}""");
			response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(45));
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.TransientFailure>().Which.RetryAfter.Should().Be(TimeSpan.FromSeconds(45));
	}

	[Fact]
	public async Task ItShouldReadTheMastodonRateLimitResetWhenThereIsNoRetryAfter() {
		var reset = DateTimeOffset.UtcNow.AddMinutes(10).ToString("o", System.Globalization.CultureInfo.InvariantCulture);
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(429, """{"error":"Throttled"}""");
			response.Headers.Add("X-RateLimit-Reset", reset);
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		var delay = result.Should().BeOfType<PublishResult.TransientFailure>().Subject.RetryAfter;
		delay.Should().BeGreaterThan(TimeSpan.FromMinutes(9)).And.BeLessThanOrEqualTo(TimeSpan.FromMinutes(10));
	}

	[Fact]
	public async Task ItShouldNotTurnAPastRetryAfterIntoTheRateLimitResetOnA429() {
		// "Retry now" is the header's answer: the reset window is only the fallback when
		// the header is ABSENT, never a replacement for a header that has already passed.
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(429, """{"error":"Throttled"}""");
			response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(
				DateTimeOffset.UtcNow.AddMinutes(-5)
			);
			response.Headers.Add(
				"X-RateLimit-Reset",
				DateTimeOffset.UtcNow.AddMinutes(30).ToString("o", System.Globalization.CultureInfo.InvariantCulture)
			);
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.TransientFailure>().Which.RetryAfter
			.Should().BeNull("the Retry-After header already says retry now");
	}

	[Fact]
	public async Task ItShouldCapAFarAwayRateLimitReset() {
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(429, "{}");
			response.Headers.Add("X-RateLimit-Reset", DateTimeOffset.UtcNow.AddDays(2).ToString("o", System.Globalization.CultureInfo.InvariantCulture));
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.TransientFailure>().Which.RetryAfter.Should().Be(TimeSpan.FromHours(1));
	}

	[Fact]
	public async Task ItShouldTreatAnUnreadableSuccessBodyAsAmbiguousNotAnException() {
		var handler = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) {
			Content = new StringContent("<html>proxy error</html>", Encoding.UTF8, "text/html"),
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Ambiguous>();
	}

	[Fact]
	public async Task ItShouldMapTransportErrorsOnTheWriteToAmbiguous() {
		var handler = new RecordingHandler(_ => throw new HttpRequestException("connection reset"));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Ambiguous>();
	}

	[Fact]
	public async Task ItShouldIgnoreTheRateLimitResetOnA5xx() {
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(503, "{}");
			response.Headers.Add("X-RateLimit-Reset", DateTimeOffset.UtcNow.AddMinutes(10).ToString("o", System.Globalization.CultureInfo.InvariantCulture));
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Ambiguous>().Which.RetryAfter
			.Should().BeNull("X-RateLimit-Reset only describes a 429 window");
	}

	[Fact]
	public async Task ItShouldStillHonourRetryAfterOnA5xx() {
		var handler = new RecordingHandler(_ => {
			var response = JsonHttpResponse.Create(503, "{}");
			response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(30));
			return response;
		});

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Ambiguous>().Which.RetryAfter.Should().Be(TimeSpan.FromSeconds(30));
	}

	[Fact]
	public async Task ItShouldCallOnBeforeWriteBeforeTheStatusPostAndAfterTheUpload() {
		var order = new List<string>();
		var handler = new RecordingHandler(request => {
			order.Add(request.RequestUri?.AbsolutePath ?? string.Empty);
			return MastodonSocialAdapterSpec._IsStatus(request)
				? MastodonSocialAdapterSpec._Status("1")
				: JsonHttpResponse.Create(200, """{"id":"m1","url":"https://x/m1"}""");
		});
		var request = MastodonSocialAdapterSpec._Request() with {
			Media = [MastodonSocialAdapterSpec._Media(null)],
			OnBeforeWrite = (position, _) => {
				order.Add($"journal {position}");
				return Task.CompletedTask;
			},
		};

		await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		order.Should().Equal("/api/v2/media", "journal 0", "/api/v1/statuses");
	}

	[Fact]
	public async Task ItShouldReconcileAsSafeToResendWithinTheIdempotencyWindowWithoutAnyHttpCall() {
		var handler = new RecordingHandler(_ => throw new InvalidOperationException("no call expected"));

		var result = await MastodonSocialAdapterSpec._Provider(handler).ReconcileAsync(
			MastodonSocialAdapterSpec._Reconcile(TimeSpan.FromMinutes(10)), CancellationToken.None
		);

		result.Should().BeOfType<ReconcileResult.SafeToResend>();
		handler.Requests.Should().BeEmpty();
	}

	// #2186 (L2): the instance dedupes an Idempotency-Key for about an hour, so a resend
	// is only ever "safe" well inside that hour; past it, protection against a duplicate is
	// the segment-results journal (#2176) plus asking the user, never a blind resend.
	[Theory]
	[InlineData(49, true)]
	[InlineData(51, false)]
	[InlineData(180, false)]
	public async Task ItShouldOnlyResendInsideTheWindowAndOtherwiseAskTheUser(int minutes, bool safe) {
		var handler = new RecordingHandler(_ => throw new InvalidOperationException("no call expected"));

		var result = await MastodonSocialAdapterSpec._Provider(handler).ReconcileAsync(
			MastodonSocialAdapterSpec._Reconcile(TimeSpan.FromMinutes(minutes)), CancellationToken.None
		);

		if (safe) {
			result.Should().BeOfType<ReconcileResult.SafeToResend>();
		} else {
			result.Should().BeOfType<ReconcileResult.NeedsReview>();
		}

		MastodonSocialAdapter.IdempotencyWindow.Should().BeLessThan(TimeSpan.FromHours(1));
	}

	[Fact]
	public async Task ItShouldNeverVouchForAResendUnderANewKeyEvenInsideTheWindow() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("111"));

		var result = await MastodonSocialAdapterSpec._Provider(handler).ReconcileAsync(
			MastodonSocialAdapterSpec._Reconcile(TimeSpan.FromMinutes(1)) with { ResendUnderNewKey = true },
			CancellationToken.None
		);

		result.Should().BeOfType<ReconcileResult.NeedsReview>();
		handler.Requests.Should().BeEmpty();
	}

	private static HttpResponseMessage _StatusWithContent(string id, string html) {
		return JsonHttpResponse.Create(
			200, JsonSerializer.Serialize(new { id, url = $"https://social.example/@me/{id}", content = html })
		);
	}

	[Fact]
	public async Task ItShouldRefuseToRecordTheOldTextWhenADedupedResendReturnsAStatusWithOtherText() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._StatusWithContent(
			"111", "<p>the text before the edit</p>"
		));

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(
			MastodonSocialAdapterSpec._Request() with { ResendPosition = 0 }, CancellationToken.None
		);

		var failure = result.Should().BeOfType<PublishResult.ContentFailure>().Subject;
		failure.Cause.Should().Contain("does not match");
		failure.StatusExists.Should().BeTrue();
		handler.Requests.Should().ContainSingle("no extra lookup: the read scope is not granted");
	}

	[Fact]
	public async Task ItShouldRecordADedupedResendWhoseRenderedContentStillReadsAsTheTextSent() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._StatusWithContent(
			"111", "<p>hello <a href=\"https://x.example/a\" rel=\"nofollow\"><span class=\"invisible\">https://</span>x.example/a</a> &amp; fediverse<br />line two</p><p>para</p>"
		));
		var request = MastodonSocialAdapterSpec._Request() with {
			PostBody = "hello https://x.example/a & fediverse\nline two\n\npara",
			ResendPosition = 0,
		};

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>().Which.RecordId.Should().Be("111");
	}

	[Theory]
	[InlineData("2 < 3 and 5 > 4", "<p>2 &lt; 3 and 5 &gt; 4</p>")]
	[InlineData("fish &amp; chips", "<p>fish &amp;amp; chips</p>")]
	[InlineData("hi :blobcat: there", "<p>hi <img src=\"https://x.example/e.png\" alt=\":blobcat:\" title=\":blobcat:\" class=\"emojione\" /> there</p>")]
	[InlineData(
		"see https://example.com/a/very/long/path/that/gets/cut/off ok",
		"<p>see <a href=\"https://example.com/a/very/long/path/that/gets/cut/off\" rel=\"nofollow noopener\"><span class=\"invisible\">https://</span><span class=\"ellipsis\">example.com/a/very/long/path</span><span class=\"invisible\">/that/gets/cut/off</span></a> ok</p>"
	)]
	public async Task ItShouldRecordADedupedResendWhoseTextHasLiteralMarkupEmojiOrALongLink(string sent, string rendered) {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._StatusWithContent("111", rendered));

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(
			MastodonSocialAdapterSpec._Request() with { PostBody = sent, ResendPosition = 0 }, CancellationToken.None
		);

		result.Should().BeOfType<PublishResult.Published>();
	}

	[Fact]
	public async Task ItShouldRefuseADedupedStatusWhoseImageCountDiffersFromTheSegment() {
		var handler = new RecordingHandler(httpRequest => httpRequest.RequestUri?.AbsolutePath == "/api/v2/media"
			? JsonHttpResponse.Create(200, """{"id":"m1","url":"https://social.example/m1"}""")
			: JsonHttpResponse.Create(
				200,
				"""{"id":"111","url":"https://social.example/@me/111","content":"<p>hello fediverse</p>","media_attachments":[]}"""
			));
		var request = MastodonSocialAdapterSpec._Request() with {
			ResendPosition = 0,
			Media = [MastodonSocialAdapterSpec._Media(null)],
		};
		var provider = MastodonSocialAdapterSpec._Provider(handler);

		var result = await provider.PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.ContentFailure>().Which.StatusExists.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldNotRetryAResendWhoseStatusCarriesNoContentToCompare() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("111"));

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(
			MastodonSocialAdapterSpec._Request() with { ResendPosition = 0 }, CancellationToken.None
		);

		var failure = result.Should().BeOfType<PublishResult.ContentFailure>("a live status must not burn retries as Ambiguous").Subject;
		failure.Cause.Should().Contain("did not return").And.NotContain("does not match");
		failure.StatusExists.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldNotLookUpTheStatusTextOnAFirstSend() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("111"));

		await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._Request(), CancellationToken.None);

		handler.Requests.Should().ContainSingle();
	}

	[Fact]
	public async Task ItShouldReconcileAsNeedsReviewBeyondTheIdempotencyWindowWithoutAnyHttpCall() {
		var handler = new RecordingHandler(_ => throw new InvalidOperationException("no call expected"));

		var result = await MastodonSocialAdapterSpec._Provider(handler).ReconcileAsync(
			MastodonSocialAdapterSpec._Reconcile(TimeSpan.FromMinutes(61)), CancellationToken.None
		);

		result.Should().BeOfType<ReconcileResult.NeedsReview>();
		handler.Requests.Should().BeEmpty();
	}

	private static PublishRequest _PixelfedRequest() {
		return MastodonSocialAdapterSpec._Request() with {
			Provider = SocialProvider.Pixelfed,
			PostBody = string.Empty,
			Media = [MastodonSocialAdapterSpec._Media("a sunset")],
		};
	}

	[Fact]
	public async Task ItShouldRefuseATextOnlyPixelfedPostWithoutAnyCall() {
		var handler = new RecordingHandler(_ => MastodonSocialAdapterSpec._Status("1"));
		var request = MastodonSocialAdapterSpec._PixelfedRequest() with { PostBody = "caption", Media = [] };

		var result = await MastodonSocialAdapterSpec._Provider(handler).PublishAsync(request, CancellationToken.None);

		result.Should().BeOfType<PublishResult.ContentFailure>().Which.Cause.Should().Contain("at least one image");
		handler.Requests.Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldPublishAPixelfedPhotoThroughTheV1MediaEndpointWithAltAndNoEmptyCaption() {
		var handler = new RecordingHandler(request => request.RequestUri?.AbsolutePath == "/api/v1/media"
			? JsonHttpResponse.Create(200, """{"id":"m1","url":"https://cdn/m1.png"}""")
			: MastodonSocialAdapterSpec._Status("111"));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._PixelfedRequest(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.Published>();
		handler.Requests.Select(r => r.RequestUri?.AbsolutePath).Should().Equal("/api/v1/media", "/api/v1/statuses");
		handler.Bodies[0].Should().Contain("a sunset");
		var body = MastodonSocialAdapterSpec._Body(handler, 1);
		body.TryGetProperty("status", out _).Should().BeFalse();
		body.GetProperty("media_ids").EnumerateArray().Select(id => id.GetString()).Should().Equal("m1");
	}

	[Fact]
	public async Task ItShouldNameTheNetworkInAPixelfedAuthFailure() {
		var handler = new RecordingHandler(_ => JsonHttpResponse.Create(401, """{"error":"invalid token"}"""));

		var result = await MastodonSocialAdapterSpec._Provider(handler)
			.PublishAsync(MastodonSocialAdapterSpec._PixelfedRequest(), CancellationToken.None);

		result.Should().BeOfType<PublishResult.AccountFailure>().Which.Cause.Should().StartWith("Pixelfed rejected");
	}

	[Fact]
	public async Task ItShouldNeverAssumeAPixelfedResendIsDeduplicated() {
		var handler = new RecordingHandler(_ => throw new InvalidOperationException("no call expected"));
		var request = MastodonSocialAdapterSpec._Reconcile(TimeSpan.FromMinutes(1)) with { Provider = SocialProvider.Pixelfed };

		var result = await MastodonSocialAdapterSpec._Provider(handler).ReconcileAsync(request, CancellationToken.None);

		result.Should().BeOfType<ReconcileResult.NeedsReview>();
	}

	private static ReconcileRequest _Reconcile(TimeSpan age) {
		return new ReconcileRequest {
			PublicationId = Guid.NewGuid(),
			IdempotencyKey = MastodonSocialAdapterSpec._Key,
			SegmentPosition = 0,
			Provider = SocialProvider.Mastodon,
			Session = MastodonSocialAdapterSpec._Request().Session,
			FirstAttemptAtUtc = DateTime.UtcNow - age,
		};
	}

	private sealed class RecordingHandler : HttpMessageHandler {
		private readonly Func<HttpRequestMessage, HttpResponseMessage> _Responder;

		public RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) {
			this._Responder = responder;
		}

		public List<HttpRequestMessage> Requests { get; } = [];

		public List<string> Bodies { get; } = [];

		protected override async Task<HttpResponseMessage> SendAsync(
			HttpRequestMessage request,
			CancellationToken cancellationToken
		) {
			var raw = request.Content is null
				? []
				: await request.Content.ReadAsByteArrayAsync(cancellationToken);
			this.Requests.Add(request);
			this.Bodies.Add(Encoding.UTF8.GetString(raw));
			return this._Responder(request);
		}
	}
}
