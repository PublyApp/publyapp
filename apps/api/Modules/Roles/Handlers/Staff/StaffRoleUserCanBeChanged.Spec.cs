using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// A staff role's member list says, per person, whether the caller may take the role from them
/// (<c>canBeChanged</c>): the staff target guard's own answer, asked once for the page. Each
/// answer is compared with what the real unassign does for that person.
/// </summary>
public sealed class StaffRoleUserCanBeChangedSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffRoleUserCanBeChangedSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAnswerLikeTheUnassignDoesForEveryHolder() {
		var roleId = await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, $"holders-{Guid.NewGuid():N}");
		var (token, _) = await StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture,
			this._AuthClient,
			AppPermissions.Staff.Roles.LIST_USERS_FOR_STAFF_ROLE,
			AppPermissions.Staff.Roles.UPDATE_FOR_STAFF
		);
		var plain = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, $"plain-{Guid.NewGuid():N}@example.com");
		var owner = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, $"owner-{Guid.NewGuid():N}@example.com", fullAccess: true);
		var (_, broader) = await StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture, this._AuthClient, AppPermissions.Staff.Roles.GET_FOR_STAFF
		);
		foreach (var holder in new[] { plain, owner, broader }) {
			await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, holder, roleId);
		}

		var answers = await this._AnswersAsync(token, roleId);

		answers[plain].Should().BeTrue();
		answers[owner].Should().BeFalse();
		answers[broader].Should().BeFalse("they hold a permission the viewer lacks");
		foreach (var (userId, answer) in answers.Where(pair => new[] { plain, owner, broader }.Contains(pair.Key))) {
			(await this._UnassignWentThroughAsync(token, roleId, userId)).Should().Be(answer);
		}
	}

	private async Task<Dictionary<Guid, bool>> _AnswersAsync(string token, Guid roleId) {
		var url = PathUtils.Join(Routes.Staff.Root, Routes.Roles.ForStaff.Root, Routes.Roles.ForStaff.Users.FindFn(roleId.ToString())) + "?limit=100";
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<Page>();
		Assert.NotNull(page);
		return page.Users.ToDictionary(user => user.Id, user => user.CanBeChanged.GetValueOrDefault());
	}

	private async Task<bool> _UnassignWentThroughAsync(string token, Guid roleId, Guid userId) {
		var url = PathUtils.Join(Routes.Staff.Root, Routes.Roles.ForStaff.Root, Routes.Roles.ForStaff.Users.UnassignFn(roleId.ToString()));
		using var request = new HttpRequestMessage(HttpMethod.Post, url).WithSessionToken(token);
		request.Content = JsonContent.Create(new { userIds = new[] { userId } });
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await response.Content.ReadFromJsonAsync<Outcome>();
		Assert.NotNull(body);
		return body.FailedCount == 0;
	}

	private sealed record User(Guid Id, bool? CanBeChanged);

	private sealed record Page(List<User> Users);

	private sealed record Outcome(int FailedCount);
}
