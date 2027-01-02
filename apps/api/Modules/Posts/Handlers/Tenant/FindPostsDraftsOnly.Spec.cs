using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Posts.Handlers.Tenant;

/// <summary>
/// <c>GET /posts?status=draft</c> (#3167): only posts with no destination, cut in the database so
/// the page and its cursor hold drafts only. Without the parameter the list is unchanged.
/// </summary>
public sealed class FindPostsDraftsOnlySpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindPostsDraftsOnlySpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public static TheoryData<string, PublicationStatus[], bool> Kinds {
		get {
			return new TheoryData<string, PublicationStatus[], bool> {
				{ "no publication", [], true },
				{ "scheduled", [PublicationStatus.Scheduled], false },
				{ "paused", [PublicationStatus.Paused], false },
				{ "being sent", [PublicationStatus.InProgress], false },
				{ "published", [PublicationStatus.Published], false },
				{ "failed", [PublicationStatus.Failed], false },
				{ "partly published", [PublicationStatus.Published, PublicationStatus.Scheduled], false },
			};
		}
	}

	[Theory]
	[MemberData(nameof(FindPostsDraftsOnlySpec.Kinds))]
	public async Task ItShouldListAPostAsADraftOnlyWhenItHasNoPublication(
		string kind,
		PublicationStatus[] statuses,
		bool isDraft
	) {
		var (tenantId, token) = await this._LoginAsync();
		var tag = "drafts-only " + Guid.NewGuid().ToString("N")[..10];
		var postId = await this._CreatePostAsync(tenantId, token, tag);
		foreach (var status in statuses) {
			await this._SeedPublicationAsync(tenantId, postId, status, isDeleted: false);
		}

		var drafts = await this._ListAsync(tenantId, token, "status=draft&q=" + Uri.EscapeDataString(tag));
		var all = await this._ListAsync(tenantId, token, "q=" + Uri.EscapeDataString(tag));

		(drafts.Data.Any(item => item.Id == postId)).Should().Be(isDraft, kind);
		all.Data.Should().ContainSingle(item => item.Id == postId, "no other caller changes");
	}

	[Fact]
	public async Task ItShouldListACancelledPostAgainAsADraft() {
		var (tenantId, token) = await this._LoginAsync();
		var tag = "drafts-only cancelled " + Guid.NewGuid().ToString("N")[..10];
		var postId = await this._CreatePostAsync(tenantId, token, tag);
		// Failed, then replaced by a newer row that was cancelled (soft-deleted): no destination left.
		await this._SeedPublicationAsync(tenantId, postId, PublicationStatus.Failed, isDeleted: false);
		await this._SeedPublicationAsync(tenantId, postId, PublicationStatus.Scheduled, isDeleted: true, sameAccountAsFirst: true);

		var drafts = await this._ListAsync(tenantId, token, "status=draft&q=" + Uri.EscapeDataString(tag));

		drafts.Data.Should().ContainSingle(item => item.Id == postId).Which.Status.Should().Be("draft");
	}

	[Fact]
	public async Task ItShouldCutPagesFromDraftsOnlyAndKeepTheSearch() {
		var (tenantId, token) = await this._LoginAsync();
		var tag = "drafts-only page " + Guid.NewGuid().ToString("N")[..10];
		var drafts = new List<Guid>();
		for (var index = 0; index < 5; index++) {
			drafts.Add(await this._CreatePostAsync(tenantId, token, $"{tag} d{index}"));
			var other = await this._CreatePostAsync(tenantId, token, $"{tag} s{index}");
			await this._SeedPublicationAsync(tenantId, other, PublicationStatus.Scheduled, isDeleted: false);
		}

		var seen = new List<Guid>();
		string? cursor = null;
		var pages = 0;
		do {
			var url = "status=draft&limit=2&q=" + Uri.EscapeDataString(tag)
				+ (cursor is null ? "" : "&cursor=" + cursor);
			var page = await this._ListAsync(tenantId, token, url);
			page.Data.Should().OnlyContain(item => item.Status == "draft");
			seen.AddRange(page.Data.Select(item => item.Id));
			cursor = page.NextCursor;
			pages++;
		} while (cursor is not null && pages < 10);

		seen.Should().BeEquivalentTo(drafts);
		pages.Should().Be(3, "five drafts at two a page, the scheduled posts never take a place");
	}

	[Fact]
	public async Task ItShouldRefuseAnUnknownStatus() {
		var (tenantId, token) = await this._LoginAsync();
		using var request = new HttpRequestMessage(HttpMethod.Get, "/posts?status=published")
			.WithSessionToken(token)
			.WithTenantId(tenantId);
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	private async Task<(Guid TenantId, string Token)> _LoginAsync() {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		return (tenantId, await this._AuthClient.LoginAsAcmeAdminAsync());
	}

	private async Task<Guid> _CreatePostAsync(Guid tenantId, string token, string body) {
		using var request = new HttpRequestMessage(HttpMethod.Post, "/posts")
			.WithSessionToken(token)
			.WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { body });
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Created);
		var created = await response.Content.ReadFromJsonAsync<ItemPayload>();
		return created is null ? throw new InvalidOperationException("Empty payload") : created.Id;
	}

	private Guid? _LastAccountId;

	private async Task _SeedPublicationAsync(
		Guid tenantId,
		Guid postId,
		PublicationStatus status,
		bool isDeleted,
		bool sameAccountAsFirst = false
	) {
		await using var db = this._Fixture.OpenDb();
		Guid accountId;
		if (sameAccountAsFirst && this._LastAccountId is { } known) {
			accountId = known;
		} else {
			var account = new SocialAccount {
				TenantId = tenantId,
				ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
				DisplayHandle = "@draftsonly.bsky.social",
				ProtectedCredentials = "enc-spec-blob",
			};
			db.Context.SocialAccount.Add(account);
			await db.Context.SaveChangesAsync();
			accountId = account.GetRequiredId();
			this._LastAccountId = accountId;
		}
		db.Context.Publication.Add(new Publication {
			TenantId = tenantId,
			PostId = postId,
			SocialAccountId = accountId,
			Status = status,
			IsDeleted = isDeleted,
			ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = $"drafts-only-{Guid.NewGuid():N}",
		});
		await db.Context.SaveChangesAsync();
		// Rows of one account must differ in CreatedAt for the replacement rule.
		await Task.Delay(20);
	}

	private async Task<ListPayload> _ListAsync(Guid tenantId, string token, string query) {
		using var request = new HttpRequestMessage(HttpMethod.Get, "/posts?" + query)
			.WithSessionToken(token)
			.WithTenantId(tenantId);
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var payload = await response.Content.ReadFromJsonAsync<ListPayload>();
		return payload is null ? throw new InvalidOperationException("Empty payload") : payload;
	}

	private sealed record ItemPayload {
		public Guid Id { get; init; }
		public string Status { get; init; } = string.Empty;
	}

	private sealed record ListPayload {
		public List<ItemPayload> Data { get; init; } = [];
		public string? NextCursor { get; init; }
	}
}
