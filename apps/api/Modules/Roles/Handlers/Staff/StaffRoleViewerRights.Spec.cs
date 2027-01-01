using System.Data.Common;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// The staff roles list, the role page and the permission catalog say what the viewer may do
/// (<c>mayGive</c>, <c>mayChangeMembers</c>): comfort for the screen, asked once per page; the
/// assignment guard still judges every action.
/// </summary>
public sealed class StaffRoleViewerRightsSpec : IClassFixture<ApiFixture> {
	private static readonly Permission _Reading = AppPermissions.Staff.Roles.LIST_FOR_STAFF;
	private static readonly Permission _ReadingOne = AppPermissions.Staff.Roles.GET_FOR_STAFF;
	private static readonly Permission _Held = AppPermissions.Staff.Users.GET_FOR_STAFF;
	private static readonly Permission _NotHeld = AppPermissions.Staff.Jobs.VIEW;

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffRoleViewerRightsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldSayARoleWhosePermissionsAreAllHeldCanBeGiven() {
		var viewer = await this._SeedViewerAsync(StaffRoleViewerRightsSpec._Reading, StaffRoleViewerRightsSpec._ReadingOne, StaffRoleViewerRightsSpec._Held);
		var role = await this._SeedRoleAsync(StaffRoleViewerRightsSpec._Held);

		(await this._ListAsync(viewer.Token, role)).Should().BeTrue();
		(await this._DetailsAsync(viewer.Token, role)).MayGive.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldSayARoleWithAPermissionTheViewerLacksCannotBeGiven() {
		var viewer = await this._SeedViewerAsync(StaffRoleViewerRightsSpec._Reading, StaffRoleViewerRightsSpec._ReadingOne, StaffRoleViewerRightsSpec._Held);
		var role = await this._SeedRoleAsync(StaffRoleViewerRightsSpec._Held, StaffRoleViewerRightsSpec._NotHeld);

		// Every holder of such a role holds that permission, so the viewer cannot change any of them either.
		(await this._ListAsync(viewer.Token, role)).Should().BeFalse();
		(await this._DetailsAsync(viewer.Token, role)).MayGive.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldReserveTheFullAccessRoleForAViewerWithFullAccess() {
		var limited = await this._SeedViewerAsync(StaffRoleViewerRightsSpec._Reading, StaffRoleViewerRightsSpec._ReadingOne);
		var fullAccessRole = await this._FullAccessRoleAsync();
		var admin = await this._AuthClient.LoginAsStaffAdminAsync();

		(await this._ListAsync(limited.Token, fullAccessRole)).Should().BeFalse();
		var seenByAdmin = await this._DetailsAsync(admin, fullAccessRole);
		seenByAdmin.MayGive.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldMarkTheCatalogPermissionsTheViewerMayGive() {
		var viewer = await this._SeedViewerAsync(
			AppPermissions.Staff.Roles.GET_FOR_STAFF,
			AppPermissions.Staff.Permissions.LIST_FOR_STAFF,
			StaffRoleViewerRightsSpec._Held
		);
		var admin = await this._AuthClient.LoginAsStaffAdminAsync();

		var limitedCatalog = await this._CatalogAsync(viewer.Token);
		limitedCatalog[StaffRoleViewerRightsSpec._Held.Key].Should().BeTrue();
		limitedCatalog[StaffRoleViewerRightsSpec._NotHeld.Key].Should().BeFalse();
		(await this._CatalogAsync(admin)).Values.Should().OnlyContain(mayGive => mayGive == true);
	}

	[Fact]
	public async Task ItShouldNeverLockAPermissionOfTheOrganisationCatalog() {
		var admin = await this._AuthClient.LoginAsStaffAdminAsync();

		var catalog = await this._CatalogAsync(admin, "tenant");

		catalog.Should().NotBeEmpty();
		catalog.Values.Should().OnlyContain(mayGive => mayGive == null, "the organisation catalog gives no answer");
	}

	[Fact]
	public async Task ItShouldNotAskTheDatabaseMoreOftenForMoreRoles() {
		var viewer = await this._SeedViewerAsync(StaffRoleViewerRightsSpec._Reading);
		var few = await this._SeedRolesAsync(3);
		var many = await this._SeedRolesAsync(30);

		var fewQueries = await this._CountAsync(viewer.UserId, few);
		var manyQueries = await this._CountAsync(viewer.UserId, many);

		manyQueries.Should().Be(fewQueries, "one call serves the whole page");
		manyQueries.Should().BeLessThanOrEqualTo(5);
	}

	private async Task<int> _CountAsync(Guid viewerId, IReadOnlyCollection<Guid> roleIds) {
		var counter = new CommandCounter();
		await using var db = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(await SpecDbHelper.GetConnectionStringAsync(this._Fixture))
				.AddInterceptors(counter)
				.Options
		);

		_ = await RoleAssignmentQueries.FindGivableStaffRoleIdsAsync(db, viewerId, roleIds);

		return counter.Count;
	}

	private async Task<List<Guid>> _SeedRolesAsync(int count) {
		var ids = new List<Guid>();
		for (var i = 0; i < count; i += 1) {
			ids.Add(await this._SeedRoleAsync(StaffRoleViewerRightsSpec._Held));
		}

		return ids;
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

	private async Task<Guid> _FullAccessRoleAsync() {
		await using var db = this._Fixture.OpenDb();
		return await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context);
	}

	private Task<(string Token, Guid UserId)> _SeedViewerAsync(params Permission[] permissions) {
		return StaffUserTestHelper.SeedStaffActorWithAsync(this._Fixture, this._AuthClient, permissions);
	}

	private async Task<bool?> _ListAsync(string token, Guid roleId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, "/staff/roles?limit=100&sort_id=created_at&sort_order=desc")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		var role = page.Data.Single(item => item.Id == roleId);
		return role.MayGive;
	}

	private async Task<Item> _DetailsAsync(string token, Guid roleId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/roles/{roleId}").WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var details = await response.Content.ReadFromJsonAsync<Details>();
		Assert.NotNull(details);
		return details.Role;
	}

	private async Task<Dictionary<string, bool?>> _CatalogAsync(string token, string scope = "staff") {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/permissions/scopes/{scope}").WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var catalog = await response.Content.ReadFromJsonAsync<Dictionary<string, Dictionary<string, CatalogItem>>>();
		Assert.NotNull(catalog);
		return catalog.Values.SelectMany(slice => slice.Values).ToDictionary(item => item.Key, item => item.MayGive);
	}

	private sealed record Item(Guid Id, bool? MayGive);

	private sealed record ListPage(List<Item> Data);

	private sealed record Details(Item Role);

	private sealed record CatalogItem(string Key, bool? MayGive);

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
