using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// A staff member cannot suspend or delete their own account, whatever their rights: the same
/// rule and response key as the tenant member routes.
/// </summary>
public sealed class OwnStaffAccountSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public OwnStaffAccountSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData("POST", "/suspend", true)]
	[InlineData("POST", "/suspend", false)]
	[InlineData("DELETE", "", true)]
	[InlineData("DELETE", "", false)]
	public async Task ItShouldRefuseActingOnYourOwnAccount(string method, string suffix, bool fullAccess) {
		var actor = await this._SeedActorAsync(fullAccess);

		using var response = await this._SendAsync(
			new HttpMethod(method), $"/staff/users/{actor.UserId}{suffix}", actor.Token
		);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnYourself);
		await this._AssertUntouchedAsync(actor.UserId);
	}

	[Theory]
	[InlineData("suspend", true)]
	[InlineData("suspend", false)]
	[InlineData("delete", true)]
	[InlineData("delete", false)]
	public async Task ItShouldHandleTheOthersAndReportYourOwnAccountInABulkAction(string action, bool fullAccess) {
		var actor = await this._SeedActorAsync(fullAccess);
		var isDelete = action == "delete";
		var otherId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"own-other-{Guid.NewGuid():N}@example.com",
			status: isDelete ? UserStatus.Suspended : UserStatus.Active
		);

		using var response = await this._SendAsync(
			HttpMethod.Post,
			$"/staff/users/bulk-{action}",
			actor.Token,
			new { userIds = new[] { actor.UserId, otherId } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<BulkResult>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(1);
		result.FailedItems.Should().Equal(
			new BulkItem(actor.UserId, ResponseKeys.CannotActOnYourself.Value)
		);
		await this._AssertUntouchedAsync(actor.UserId);
		var other = await this._ReadUserAsync(otherId);
		other.Status.Should().Be(UserStatus.Suspended);
		other.IsDeleted.Should().Be(isDelete);
		await this._AssertAuditAsync(
			isDelete ? UserAuditActions.Staff.User.Bulk.Deleted : UserAuditActions.Staff.User.Bulk.Suspended,
			actor.UserId,
			otherId
		);
	}

	private sealed record BulkItem(Guid UserId, string Error);

	private sealed record BulkResult(int SucceededCount, int FailedCount, List<BulkItem> FailedItems);

	private async Task<(string Token, Guid UserId)> _SeedActorAsync(bool fullAccess) {
		if (!fullAccess) {
			return await StaffUserTestHelper.SeedStaffActorWithAsync(
				this._Fixture,
				this._AuthClient,
				AppPermissions.Staff.Users.SUSPEND_FOR_STAFF,
				AppPermissions.Staff.Users.DELETE_FOR_STAFF
			);
		}

		var email = $"own-actor-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email, fullAccess: true);
		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), userId);
	}

	private async Task<HttpResponseMessage> _SendAsync(
		HttpMethod method,
		string url,
		string token,
		object? body = null
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token);
		if (body is not null) {
			request.Content = JsonContent.Create(body);
		}

		return await this._Http.SendAsync(request);
	}

	private async Task<User> _ReadUserAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.User.IgnoreQueryFilters().AsNoTracking().FirstAsync(u => u.Id == userId);
	}

	private async Task _AssertUntouchedAsync(Guid userId) {
		var user = await this._ReadUserAsync(userId);
		user.Status.Should().Be(UserStatus.Active);
		user.IsDeleted.Should().BeFalse();
	}

	private async Task _AssertAuditAsync(string action, Guid actorUserId, Guid succeededId) {
		await using var db = this._Fixture.OpenDb();
		var details = await db.Context.AuditLog
			.Where(log => log.Action == action && log.UserId == actorUserId)
			.Select(log => log.Details)
			.SingleAsync();
		Assert.NotNull(details);
		using var json = JsonDocument.Parse(details);
		json.RootElement.GetProperty("SucceededUserIds").EnumerateArray()
			.Select(id => id.GetGuid()).Should().Equal(succeededId);
		var failed = json.RootElement.GetProperty("FailedItems").EnumerateArray()
			.Should().ContainSingle().Subject;
		failed.GetProperty("UserId").GetGuid().Should().Be(actorUserId);
		failed.GetProperty("Error").GetString().Should().Be(ResponseKeys.CannotActOnYourself.Value);
	}
}
