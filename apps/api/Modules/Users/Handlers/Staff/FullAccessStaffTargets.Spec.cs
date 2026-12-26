using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// A staff member who is not full access must not act on a full-access staff account, whatever
/// route permission they hold: taking over that account (new e-mail, then a password reset)
/// would hand them every right. Each test gives the actor ONLY the route permission, so a 403
/// can only come from the target check.
/// </summary>
public sealed class FullAccessStaffTargetsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FullAccessStaffTargetsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldRefuseChangingTheEmailOfAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.UPDATE_EMAIL_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Patch, $"/staff/users/{target.Id}/email", token,
			new { email = $"takeover-{Guid.NewGuid():N}@example.com" }
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._ReadUserAsync(target.Id)).Email.Should().Be(target.Email);
	}

	[Fact]
	public async Task ItShouldRefuseChangingTheProfileOfAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.UPDATE_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Patch, $"/staff/users/{target.Id}", token, new { firstName = "Changed" }
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._ReadUserAsync(target.Id)).FirstName.Should().NotBe("Changed");
	}

	[Fact]
	public async Task ItShouldRefuseSuspendingAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.SUSPEND_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Post, $"/staff/users/{target.Id}/suspend", token
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._ReadUserAsync(target.Id)).Status.Should().Be(UserStatus.Active);
	}

	[Fact]
	public async Task ItShouldRefuseReactivatingAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true, UserStatus.Suspended);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.REACTIVATE_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Post, $"/staff/users/{target.Id}/reactivate", token
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._ReadUserAsync(target.Id)).Status.Should().Be(UserStatus.Suspended);
	}

	[Fact]
	public async Task ItShouldRefuseDeletingAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true, UserStatus.Suspended);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.DELETE_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Delete, $"/staff/users/{target.Id}", token
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._ReadUserAsync(target.Id)).IsDeleted.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldRefuseTakingTheFullAccessRoleAwayFromAStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.UPDATE_ROLES_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Put, $"/staff/users/{target.Id}/roles", token, new { roleIds = Array.Empty<Guid>() }
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(response);
		(await this._HoldsFullAccessAsync(target.Id)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldRefuseUnassigningTheFullAccessRoleFromARoleScreen() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		await using var db = this._Fixture.OpenDb();
		var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context);

		using var response = await this._SendAsync(
			HttpMethod.Post, $"/staff/roles/{roleId}/users/unassign", token, new { userIds = new[] { target.Id } }
		);

		await FullAccessStaffTargetsSpec._AssertForbiddenAsync(
			response,
			ResponseKeys.FullAccessRoleAssignmentRefused
		);
		(await this._HoldsFullAccessAsync(target.Id)).Should().BeTrue();
	}

	[Theory]
	[InlineData("suspend", "SUSPEND_FOR_STAFF", UserStatus.Active)]
	[InlineData("reactivate", "REACTIVATE_FOR_STAFF", UserStatus.Suspended)]
	[InlineData("delete", "DELETE_FOR_STAFF", UserStatus.Suspended)]
	public async Task ItShouldReportAFullAccessTargetAsRefusedInABulkAction(
		string action,
		string permissionName,
		UserStatus targetStatus
	) {
		var target = await this._SeedTargetAsync(fullAccess: true, targetStatus);
		var plain = await this._SeedTargetAsync(fullAccess: false, targetStatus);
		var permission = permissionName switch {
			"SUSPEND_FOR_STAFF" => AppPermissions.Staff.Users.SUSPEND_FOR_STAFF,
			"REACTIVATE_FOR_STAFF" => AppPermissions.Staff.Users.REACTIVATE_FOR_STAFF,
			_ => AppPermissions.Staff.Users.DELETE_FOR_STAFF,
		};
		var token = await this._SeedActorTokenAsync(permission);

		using var response = await this._SendAsync(
			HttpMethod.Post, $"/staff/users/bulk-{action}", token, new { userIds = new[] { target.Id, plain.Id } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<BulkResult>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(1, "the plain target is still handled");
		result.FailedItems.Should().ContainSingle(item => item.UserId == target.Id);
		(await this._ReadUserAsync(target.Id)).Status.Should().Be(targetStatus);
		(await this._ReadUserAsync(target.Id)).IsDeleted.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldSeparateSuspendedAndRefusedTargetsInTheBulkAudit() {
		var refusedTarget = await this._SeedTargetAsync(fullAccess: true);
		var plain = await this._SeedTargetAsync(fullAccess: false);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.SUSPEND_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Post, "/staff/users/bulk-suspend", token,
			new { userIds = new[] { refusedTarget.Id, plain.Id } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		await using var db = this._Fixture.OpenDb();
		var details = await db.Context.AuditLog
			.Where(log => log.Action == UserAuditActions.Staff.User.Bulk.Suspended
				&& log.Details != null
				&& log.Details.Contains(plain.Id.ToString()))
			.Select(log => log.Details)
			.SingleAsync();
		Assert.NotNull(details);
		using var json = JsonDocument.Parse(details);
		_ReadIds(json, "RequestedUserIds").Should().BeEquivalentTo([refusedTarget.Id, plain.Id]);
		_ReadIds(json, "SucceededUserIds").Should().Equal(plain.Id);
		json.RootElement.GetProperty("FailedItems").EnumerateArray().Should().ContainSingle()
			.Which.GetProperty("UserId").GetGuid().Should().Be(refusedTarget.Id);

		static IEnumerable<Guid> _ReadIds(JsonDocument json, string name) {
			return json.RootElement.GetProperty(name).EnumerateArray().Select(id => id.GetGuid());
		}
	}

	[Fact]
	public async Task ItShouldLetAFullAccessActorChangeTheEmailOfAFullAccessStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: true);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var email = $"renamed-{Guid.NewGuid():N}@example.com";

		using var response = await this._SendAsync(
			HttpMethod.Patch, $"/staff/users/{target.Id}/email", token, new { email }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._ReadUserAsync(target.Id)).Email.Should().Be(email);
	}

	[Fact]
	public async Task ItShouldLetALimitedActorChangeTheEmailOfAPlainStaffUser() {
		var target = await this._SeedTargetAsync(fullAccess: false);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Users.UPDATE_EMAIL_FOR_STAFF);
		var email = $"renamed-{Guid.NewGuid():N}@example.com";

		using var response = await this._SendAsync(
			HttpMethod.Patch, $"/staff/users/{target.Id}/email", token, new { email }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private sealed record BulkItem(Guid UserId, string Error);

	private sealed record BulkResult(int SucceededCount, int FailedCount, List<BulkItem> FailedItems);

	private async Task<(Guid Id, string Email)> _SeedTargetAsync(
		bool fullAccess,
		UserStatus status = UserStatus.Active
	) {
		var email = $"target-{Guid.NewGuid():N}@example.com";
		var id = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, email, fullAccess: fullAccess, status: status
		);
		return (id, email);
	}

	private async Task<string> _SeedActorTokenAsync(Permission permission) {
		var (token, _) = await StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture, this._AuthClient, permission
		);
		return token;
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

	private async Task<bool> _HoldsFullAccessAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from uap in db.Context.UserAccountRole
			join account in db.Context.UserAccount on uap.UserAccountId equals account.Id
			join role in db.Context.Role on uap.RoleId equals role.Id
			where account.UserId == userId && account.Scope == AccountScope.Staff && role.IsFullAccess
			select uap.RoleId
		).AnyAsync();
	}

	private static async Task _AssertForbiddenAsync(
		HttpResponseMessage response,
		TranslationKey? key = null
	) {
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(key ?? ResponseKeys.FullAccessAccountProtected);
	}
}
