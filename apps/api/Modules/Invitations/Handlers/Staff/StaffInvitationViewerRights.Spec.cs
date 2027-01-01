using System.Data.Common;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

/// <summary>
/// The staff invitations list and page say what the viewer may do to each invitation
/// (<c>canRevoke</c>, <c>canSend</c>): comfort for the screen, asked once per page; the action
/// endpoints still judge.
/// </summary>
public sealed class StaffInvitationViewerRightsSpec : IClassFixture<ApiFixture> {
	private static readonly Permission _Listing = AppPermissions.Staff.Invitations.LIST_FOR_STAFF;
	private static readonly Permission _ReadingOne = AppPermissions.Staff.Invitations.GET_FOR_STAFF;
	private static readonly Permission _Held = AppPermissions.Staff.Users.GET_FOR_STAFF;
	private static readonly Permission _NotHeld = AppPermissions.Staff.Jobs.VIEW;

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffInvitationViewerRightsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAllowEverythingOnAnInvitationWhoseRolesAreHeld() {
		var viewer = await this._SeedViewerAsync();
		var invitation = await this._SeedInvitationAsync(await this._SeedRoleAsync(StaffInvitationViewerRightsSpec._Held));

		(await this._ListAsync(viewer.Token, invitation)).Should().Be(new Actions(true, true));
		(await this._DetailsAsync(viewer.Token, invitation)).Should().Be(new Actions(true, true));
	}

	[Fact]
	public async Task ItShouldKeepCancellingButNotSendingWhenARolePermissionIsNotHeld() {
		var viewer = await this._SeedViewerAsync();
		var invitation = await this._SeedInvitationAsync(await this._SeedRoleAsync(StaffInvitationViewerRightsSpec._NotHeld));

		(await this._ListAsync(viewer.Token, invitation)).Should().Be(new Actions(true, false));
		(await this._DetailsAsync(viewer.Token, invitation)).Should().Be(new Actions(true, false));
	}

	[Fact]
	public async Task ItShouldRefuseEverythingOnAFullAccessInvitationExceptForFullAccess() {
		var viewer = await this._SeedViewerAsync();
		var admin = await this._AuthClient.LoginAsStaffAdminAsync();
		await using var db = this._Fixture.OpenDb();
		var invitation = await InvitationTestHelper.SeedStaffInvitationAsync(
			this._Fixture, roleId: await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context)
		);

		(await this._ListAsync(viewer.Token, invitation.Id)).Should().Be(new Actions(false, false));
		(await this._ListAsync(admin, invitation.Id)).Should().Be(new Actions(true, true));
	}

	[Fact]
	public async Task ItShouldAnswerNothingAboutSendingInTheStaffViewOfAnOrganisation() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Invitation rights {Guid.NewGuid():N}");
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		var (token, _) = await StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture, this._AuthClient, AppPermissions.Staff.Invitations.LIST_FOR_TENANT
		);

		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/tenants/{tenantId}/invitations?limit=100")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		var item = page.Data.Single(candidate => candidate.Id == invitationId);
		item.CanRevoke.Should().BeTrue();
		item.CanSend.Should().BeNull("there is no re-send in this view");
	}

	[Fact]
	public async Task ItShouldNotAskTheDatabaseMoreOftenForMoreInvitations() {
		var viewer = await this._SeedViewerAsync();
		var role = await this._SeedRoleAsync(StaffInvitationViewerRightsSpec._Held);
		var few = new List<Guid>();
		var many = new List<Guid>();
		for (var i = 0; i < 30; i += 1) {
			var id = await this._SeedInvitationAsync(role);
			many.Add(id);
			if (i < 3) {
				few.Add(id);
			}
		}

		var fewQueries = await this._CountAsync(viewer.UserId, few);
		var manyQueries = await this._CountAsync(viewer.UserId, many);

		manyQueries.Should().Be(fewQueries, "one call serves the whole page");
		manyQueries.Should().BeLessThanOrEqualTo(8);
	}

	private async Task<int> _CountAsync(Guid viewerId, IReadOnlyCollection<Guid> invitationIds) {
		var counter = new CommandCounter();
		await using var db = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(await SpecDbHelper.GetConnectionStringAsync(this._Fixture))
				.AddInterceptors(counter)
				.Options
		);

		_ = await new InvitationViewerRights(db).FindAsync(RoleAssignmentActor.Staff(viewerId), invitationIds);

		return counter.Count;
	}

	private async Task<Guid> _SeedInvitationAsync(Guid roleId) {
		return (await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture, roleId: roleId)).Id;
	}

	private Task<(string Token, Guid UserId)> _SeedViewerAsync() {
		return StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture,
			this._AuthClient,
			StaffInvitationViewerRightsSpec._Listing,
			StaffInvitationViewerRightsSpec._ReadingOne,
			StaffInvitationViewerRightsSpec._Held
		);
	}

	private async Task<Guid> _SeedRoleAsync(params Permission[] permissions) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole($"rights-role-{Guid.NewGuid():N}", "Test-only role");
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var permission in permissions) {
			_ = db.Context.RolePermission.Add(new RolePermission {
				RoleId = role.GetRequiredId(),
				PermissionKey = permission.Key,
			});
		}

		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<Actions> _ListAsync(string token, Guid invitationId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, "/staff/invitations?limit=100&sort_id=created_at&sort_order=desc")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		var item = page.Data.Single(candidate => candidate.Id == invitationId);
		return new Actions(item.CanRevoke, item.CanSend);
	}

	private async Task<Actions> _DetailsAsync(string token, Guid invitationId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/invitations/{invitationId}").WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var details = await response.Content.ReadFromJsonAsync<Item>();
		Assert.NotNull(details);
		return new Actions(details.CanRevoke, details.CanSend);
	}

	private sealed record Actions(bool? CanRevoke, bool? CanSend);

	private sealed record Item(Guid Id, bool? CanRevoke, bool? CanSend);

	private sealed record ListPage(List<Item> Data);

	private sealed class CommandCounter : DbCommandInterceptor {
		private int _Count;

		public int Count {
			get { return this._Count; }
		}

		public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<DbDataReader> result,
			CancellationToken cancellationToken = default
		) {
			_ = Interlocked.Increment(ref this._Count);
			return new ValueTask<InterceptionResult<DbDataReader>>(result);
		}
	}
}
