using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// The organisation's own members list says, per member, whether the signed-in member may act
/// on them (<c>canBeChanged</c>): an owner is closed to a member who is not an owner. Each answer
/// is compared with what the suspend and remove routes then do.
/// </summary>
public sealed class TenantMemberCanBeChangedForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantMemberCanBeChangedForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData(false, false)]
	[InlineData(true, false)]
	[InlineData(false, true)]
	[InlineData(true, true)]
	public async Task ItShouldAnswerLikeTheRoutesDo(bool targetIsOwner, bool actorIsOwner) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member rights {Guid.NewGuid():N}");
		var actor = await this._SeedMemberAsync(tenantId, actorIsOwner);
		var target = await this._SeedMemberAsync(tenantId, targetIsOwner);
		// A second owner, so the last-owner rule never decides the answer.
		_ = await this._SeedMemberAsync(tenantId, true);

		var answer = await this._AnswerAsync(actor.Token, tenantId, target.UserId);

		answer.Should().Be(!targetIsOwner || actorIsOwner);
		var statuses = new List<HttpStatusCode>();
		foreach (var segment in new[] { Routes.Users.ForTenant.Suspend, Routes.Users.ForTenant.Delete }) {
			var url = PathUtils.Join(Routes.Tenant.Root, Routes.Users.ForTenant.Root, segment.Replace("{userId}", target.UserId.ToString()));
			using var request = new HttpRequestMessage(
				segment == Routes.Users.ForTenant.Delete ? HttpMethod.Delete : HttpMethod.Post, url
			).WithSessionToken(actor.Token).WithTenantId(tenantId);
			using var response = await this._Http.SendAsync(request);
			statuses.Add(response.StatusCode);
		}

		statuses.Select(status => status != HttpStatusCode.Forbidden).Should().AllBeEquivalentTo(answer);
	}

	[Fact]
	public async Task ItShouldLeaveCanBeEditedUnansweredInTheOrganisationList() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member rights {Guid.NewGuid():N}");
		var viewer = await this._SeedMemberAsync(tenantId, false);
		var other = await this._SeedMemberAsync(tenantId, false);
		await using (var db = this._Fixture.OpenDb()) {
			_ = db.Context.UserAccount.Add(UserAccount.CreateStaffAccount(other.UserId));
			_ = await db.Context.SaveChangesAsync();
		}

		var url = PathUtils.Join(Routes.Tenant.Root, Routes.Users.ForTenant.Root, Routes.Users.ForTenant.Find) + "?limit=100";
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(viewer.Token).WithTenantId(tenantId);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<Page>();
		Assert.NotNull(page);
		page.Data.Should().NotBeEmpty();
		page.Data.Should().OnlyContain(item => item.CanBeEdited == null);
	}

	private async Task<bool> _AnswerAsync(string token, Guid tenantId, Guid userId) {
		var url = PathUtils.Join(Routes.Tenant.Root, Routes.Users.ForTenant.Root, Routes.Users.ForTenant.Find) + "?limit=100";
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(token).WithTenantId(tenantId);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<Page>();
		Assert.NotNull(page);
		return page.Data.Single(item => item.Id == userId).CanBeChanged.GetValueOrDefault();
	}

	private async Task<(string Token, Guid UserId)> _SeedMemberAsync(Guid tenantId, bool owner) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture,
			tenantId,
			[
				AppPermissions.Tenant.Members.VIEW.Key,
				AppPermissions.Tenant.Members.SUSPEND.Key,
				AppPermissions.Tenant.Members.REMOVE.Key,
			]
		);
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User.Where(u => u.Email == email).Select(u => u.GetRequiredId()).SingleAsync();
		if (owner) {
			await TenantUserTestHelper.SetFullAccessAsync(this._Fixture, tenantId, userId, true);
		}

		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), userId);
	}

	private sealed record Item(Guid Id, bool? CanBeChanged, bool? CanBeEdited);

	private sealed record Page(List<Item> Data);
}
