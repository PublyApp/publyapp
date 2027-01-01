using System.Data.Common;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// The staff users list and details say, per person, whether the caller's rights reach the
/// account (<c>canBeChanged</c>). Comfort for the screen: it is the staff target guard's own
/// answer, asked once for the whole page; the guard still judges every action.
/// </summary>
public sealed class StaffUserCanBeChangedSpec : IClassFixture<ApiFixture> {
	private static readonly Permission _Reading = AppPermissions.Staff.Users.LIST_FOR_STAFF;
	private static readonly Permission _ReadingOne = AppPermissions.Staff.Users.GET_FOR_STAFF;
	private static readonly Permission _Other = AppPermissions.Staff.Roles.GET_FOR_STAFF;

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffUserCanBeChangedSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldSayANormalColleagueCanBeChanged() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);
		var colleague = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._ReadingOne);

		(await this._ListAsync(viewer.Token, colleague.UserId)).Should().BeTrue();
		(await this._DetailsAsync(viewer.Token, colleague.UserId)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldSayAColleagueWithAPermissionTheViewerLacksCannotBeChanged() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);
		var colleague = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._ReadingOne, StaffUserCanBeChangedSpec._Other);

		(await this._ListAsync(viewer.Token, colleague.UserId)).Should().BeFalse();
		(await this._DetailsAsync(viewer.Token, colleague.UserId)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldSayAFullAccessStaffUserCannotBeChangedByAViewerWithoutFullAccess() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);
		var owner = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"canbe-{Guid.NewGuid():N}@example.com", fullAccess: true
		);

		(await this._ListAsync(viewer.Token, owner)).Should().BeFalse();
		(await this._DetailsAsync(viewer.Token, owner)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldSayAPersonWithFullAccessInAnOrganisationCannotBeChanged() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Canbe {Guid.NewGuid():N}");
		var person = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"canbe-{Guid.NewGuid():N}@example.com"
		);
		await TenantUserTestHelper.AttachTenantAccountAsync(this._Fixture, tenantId, person, fullAccess: true);

		(await this._ListAsync(viewer.Token, person)).Should().BeFalse();
		(await this._DetailsAsync(viewer.Token, person)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldAnswerForTheViewerOwnAccountLikeTheActionsDo() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);

		(await this._ListAsync(viewer.Token, viewer.UserId)).Should().BeTrue();
		(await this._DetailsAsync(viewer.Token, viewer.UserId)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldSayEveryoneCanBeChangedForAViewerWithFullAccess() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var owner = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"canbe-{Guid.NewGuid():N}@example.com", fullAccess: true
		);
		var colleague = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._ReadingOne, StaffUserCanBeChangedSpec._Other);

		(await this._ListAsync(token, owner)).Should().BeTrue();
		(await this._ListAsync(token, colleague.UserId)).Should().BeTrue();
		(await this._DetailsAsync(token, owner)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldNotAskTheDatabaseMoreOftenForMorePeopleOnThePage() {
		var viewer = await this._SeedViewerAsync(StaffUserCanBeChangedSpec._Reading, StaffUserCanBeChangedSpec._ReadingOne);
		var few = await this._SeedColleaguesAsync(3);
		var many = await this._SeedColleaguesAsync(30);

		var fewQueries = await this._CountGuardQueriesAsync(viewer.UserId, few);
		var manyQueries = await this._CountGuardQueriesAsync(viewer.UserId, many);

		manyQueries.Should().Be(fewQueries, "one guard call serves the whole page");
		manyQueries.Should().BeLessThanOrEqualTo(5);
	}

	private async Task<int> _CountGuardQueriesAsync(Guid viewerId, IReadOnlyCollection<Guid> targets) {
		var counter = new CommandCounter();
		await using var db = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(await SpecDbHelper.GetConnectionStringAsync(this._Fixture))
				.AddInterceptors(counter)
				.Options
		);

		_ = await new StaffTargetGuard(db).FindRefusedAsync(viewerId, targets);

		return counter.Count;
	}

	private async Task<List<Guid>> _SeedColleaguesAsync(int count) {
		var ids = new List<Guid>();
		for (var i = 0; i < count; i += 1) {
			ids.Add(await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture, $"canbe-{Guid.NewGuid():N}@example.com"
			));
		}

		return ids;
	}

	private Task<(string Token, Guid UserId)> _SeedViewerAsync(params Permission[] permissions) {
		return StaffUserTestHelper.SeedStaffActorWithAsync(this._Fixture, this._AuthClient, permissions);
	}

	private async Task<bool> _ListAsync(string token, Guid userId) {
		var email = await this._EmailOfAsync(userId);
		using var request = new HttpRequestMessage(
			HttpMethod.Get, StaffUserTestHelper.GetFindUrl(limit: 50, q: email)
		).WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		return page.Data.Single(item => item.Id == userId).CanBeChanged;
	}

	private async Task<bool> _DetailsAsync(string token, Guid userId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/users/{userId}")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var item = await response.Content.ReadFromJsonAsync<Item>();
		Assert.NotNull(item);
		return item.CanBeChanged;
	}

	private async Task<string> _EmailOfAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.User.IgnoreQueryFilters().Where(u => u.Id == userId)
			.Select(u => u.Email).SingleAsync();
	}

	private sealed record Item(Guid Id, bool CanBeChanged);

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
