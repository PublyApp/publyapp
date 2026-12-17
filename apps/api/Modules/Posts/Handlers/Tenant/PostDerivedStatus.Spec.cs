using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.SocialAccounts.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Posts.Handlers.Tenant;

/// <summary>
/// The served post status is DERIVED from the post's publications (Epic D §2), never
/// the stored <c>Post.Status</c> column (always Draft): list, detail and update agree.
/// </summary>
public sealed class PostDerivedStatusSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public PostDerivedStatusSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public static TheoryData<string, PublicationStatus[]> Cases {
		get {
			return new TheoryData<string, PublicationStatus[]> {
				{ "draft", [] },
				{ "scheduled", [PublicationStatus.Scheduled, PublicationStatus.Scheduled] },
				{ "published", [PublicationStatus.Published] },
				{ "partial", [PublicationStatus.Published, PublicationStatus.Scheduled] },
				{ "failed", [PublicationStatus.Published, PublicationStatus.Failed] },
			};
		}
	}

	[Theory]
	[MemberData(nameof(PostDerivedStatusSpec.Cases))]
	public async Task ItShouldServeTheDerivedStatusOnListDetailAndUpdate(
		string expected,
		PublicationStatus[] publicationStatuses
	) {
		var tenantId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var body = "derived status " + Guid.NewGuid().ToString("N")[..8];
		var postId = await this._CreatePostAsync(tenantId, token, body);
		await this._SeedPublicationsAsync(tenantId, postId, publicationStatuses);

		var detail = await this._SendAsync<StatusPayload>(
			HttpMethod.Get, PathUtils.Join("/posts", postId.ToString()), tenantId, token, null
		);
		var update = await this._SendAsync<StatusPayload>(
			HttpMethod.Patch, PathUtils.Join("/posts", postId.ToString()), tenantId, token,
			new { body = body + " edited" }
		);
		var list = await this._SendAsync<ListPayload>(
			HttpMethod.Get, "/posts?q=" + Uri.EscapeDataString(body), tenantId, token, null
		);

		detail.Status.Should().Be(expected);
		update.Status.Should().Be(expected);
		list.Data.Should().ContainSingle(item => item.Id == postId)
			.Which.Status.Should().Be(expected);
	}

	private async Task<Guid> _CreatePostAsync(Guid tenantId, string token, string body) {
		var created = await this._SendAsync<StatusPayload>(
			HttpMethod.Post, "/posts", tenantId, token, new { body }
		);
		created.Status.Should().Be("draft");
		return created.Id;
	}

	private async Task _SeedPublicationsAsync(
		Guid tenantId,
		Guid postId,
		PublicationStatus[] statuses
	) {
		await using var db = this._Fixture.OpenDb();
		foreach (var status in statuses) {
			var account = new SocialAccount {
				TenantId = tenantId,
				ExternalAccountId = $"did:plc:{Guid.NewGuid():N}",
				DisplayHandle = "@derivedstatus.bsky.social",
				ProtectedCredentials = "enc-spec-blob",
			};
			db.Context.SocialAccount.Add(account);
			await db.Context.SaveChangesAsync();
			db.Context.Publication.Add(new Publication {
				TenantId = tenantId,
				PostId = postId,
				SocialAccountId = account.GetRequiredId(),
				Status = status,
				ScheduledAtUtc = DateTime.UtcNow.AddHours(1),
				ScheduledTimeZone = "Etc/UTC",
				IdempotencyKey = $"derived-status-{Guid.NewGuid():N}",
			});
		}
		await db.Context.SaveChangesAsync();
	}

	private async Task<T> _SendAsync<T>(
		HttpMethod method,
		string url,
		Guid tenantId,
		string token,
		object? content
	) {
		using var request = new HttpRequestMessage(method, url)
			.WithSessionToken(token)
			.WithTenantId(tenantId);
		if (content is not null) {
			request.Content = JsonContent.Create(content);
		}
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().BeOneOf(HttpStatusCode.OK, HttpStatusCode.Created);
		var payload = await response.Content.ReadFromJsonAsync<T>();
		if (payload is null) {
			throw new InvalidOperationException("Empty payload");
		}
		return payload;
	}

	private sealed record StatusPayload {
		public Guid Id { get; init; }
		public string Status { get; init; } = string.Empty;
	}

	private sealed record ListPayload {
		public List<StatusPayload> Data { get; init; } = [];
	}
}
