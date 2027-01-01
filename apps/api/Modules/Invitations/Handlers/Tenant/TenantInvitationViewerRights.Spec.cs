using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

/// <summary>
/// The organisation's invitation list says what the viewer may do to each invitation
/// (<c>canRevoke</c>, <c>canSend</c>): comfort for the screen; the action endpoints still judge.
/// Every spec seeds its own tenant.
/// </summary>
public sealed class TenantInvitationViewerRightsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantInvitationViewerRightsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAllowAnOrdinaryInvitationToAMemberWhoHoldsItsRoles() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		(await this._ListAsync(token, tenantId, invitationId)).Should().Be(new Actions(true, true));
	}

	[Fact]
	public async Task ItShouldClosePendingInvitationToFullAccessForANonOwnerAndOpenItForAnOwner() {
		var tenantId = await this._SeedTenantAsync();
		var (memberToken, _) = await this._SeedMemberAsync(tenantId);
		var (ownerToken, ownerId) = await this._SeedMemberAsync(tenantId);
		await TenantUserTestHelper.SetFullAccessAsync(this._Fixture, tenantId, ownerId, true);
		await using var db = this._Fixture.OpenDb();
		var roleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, roleIds: [roleId]
		);

		(await this._ListAsync(memberToken, tenantId, invitationId)).Should().Be(new Actions(false, false));
		(await this._ListAsync(ownerToken, tenantId, invitationId)).Should().Be(new Actions(true, true));
	}

	private Task<Guid> _SeedTenantAsync() {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Invitation rights {Guid.NewGuid():N}");
	}

	private async Task<(string Token, Guid UserId)> _SeedMemberAsync(Guid tenantId) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Invitations.VIEW.Key]
		);
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User.Where(u => u.Email == email).Select(u => u.GetRequiredId()).SingleAsync();
		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), userId);
	}

	private async Task<Actions> _ListAsync(string token, Guid tenantId, Guid invitationId) {
		var url = PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Invitations.ForTenant.Root,
			Routes.Invitations.ForTenant.Find
		) + "?limit=100";
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(token).WithTenantId(tenantId);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		var item = page.Data.Single(candidate => candidate.Id == invitationId);
		return new Actions(item.CanRevoke, item.CanSend);
	}

	private sealed record Actions(bool? CanRevoke, bool? CanSend);

	private sealed record Item(Guid Id, bool? CanRevoke, bool? CanSend);

	private sealed record ListPage(List<Item> Data);
}
