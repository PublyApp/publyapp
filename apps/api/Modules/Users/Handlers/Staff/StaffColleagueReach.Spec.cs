using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// A caller acts on a staff colleague only when they hold every permission the colleague holds,
/// and a caller gives only permissions they hold: the cases around the rule (invitation link,
/// resend and cancel, roles already held, unknown keys, the colleague's e-mail).
/// </summary>
public sealed class StaffColleagueReachSpec : IClassFixture<ApiFixture> {
	private static readonly Permission _Other = AppPermissions.Staff.Roles.GET_FOR_STAFF;

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffColleagueReachSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public enum Act {
		ChangeEmail,
		Suspend,
	}

	[Theory]
	[InlineData(Act.ChangeEmail)]
	[InlineData(Act.Suspend)]
	public async Task ItShouldRefuseAColleagueWithPermissionsTheCallerDoesNotHold(Act act) {
		var route = StaffColleagueReachSpec._RoutePermission(act);
		var caller = await this._SeedStaffAsync(route);
		var colleague = await this._SeedStaffAsync(route, StaffColleagueReachSpec._Other);

		using var response = await this._SendAsync(act, caller.Token, colleague.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.FullAccessAccountProtected);
	}

	[Theory]
	[InlineData(Act.ChangeEmail)]
	[InlineData(Act.Suspend)]
	public async Task ItShouldAllowAColleagueWhoseEveryPermissionTheCallerHolds(Act act) {
		var route = StaffColleagueReachSpec._RoutePermission(act);
		var caller = await this._SeedStaffAsync(route, StaffColleagueReachSpec._Other);
		var colleague = await this._SeedStaffAsync(route);

		using var response = await this._SendAsync(act, caller.Token, colleague.UserId);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	[Fact]
	public async Task ItShouldAllowACallerToChangeTheirOwnEmail() {
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Users.UPDATE_EMAIL_FOR_STAFF);

		using var response = await this._SendAsync(Act.ChangeEmail, caller.Token, caller.UserId);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	[Fact]
	public async Task ItShouldAllowAFullAccessCallerToChangeAnyColleagueEmail() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var colleague = await this._SeedStaffAsync(
			AppPermissions.Staff.Users.UPDATE_EMAIL_FOR_STAFF, StaffColleagueReachSpec._Other
		);

		using var response = await this._SendAsync(Act.ChangeEmail, token, colleague.UserId);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	[Theory]
	[InlineData("link")]
	[InlineData("resend")]
	public async Task ItShouldRefuseTheLinkAndTheResendOfAnInvitationToARoleTheCallerDoesNotHold(string action) {
		var invitationId = await this._InviteAsAdminAsync();
		var caller = await this._SeedStaffAsync(
			action == "link"
				? AppPermissions.Staff.Invitations.GET_LINK_FOR_STAFF
				: AppPermissions.Staff.Invitations.RESEND_FOR_STAFF
		);
		using var request = action == "link"
			? new HttpRequestMessage(HttpMethod.Get, $"/staff/invitations/{invitationId}/link")
			: new HttpRequestMessage(HttpMethod.Post, $"/staff/invitations/{invitationId}/resend");
		_ = request.WithSessionToken(caller.Token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotGiveRoleWithUnheldPermissions);
	}

	[Fact]
	public async Task ItShouldAllowCancellingAnInvitationToARoleTheCallerDoesNotHold() {
		var invitationId = await this._InviteAsAdminAsync();
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Invitations.REVOKE_FOR_STAFF);
		using var request = new HttpRequestMessage(HttpMethod.Delete, $"/staff/invitations/{invitationId}")
			.WithSessionToken(caller.Token);

		using var response = await this._Http.SendAsync(request);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	[Fact]
	public async Task ItShouldNotRefuseARoleEveryReceiverAlreadyHolds() {
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		var colleague = await this._SeedStaffAsync(StaffColleagueReachSpec._Other);
		var strongRole = await this._RoleOfAsync(colleague.UserId);

		using var request = new HttpRequestMessage(HttpMethod.Post, $"/staff/roles/{strongRole}/users/assign")
			.WithSessionToken(caller.Token);
		request.Content = JsonContent.Create(new { userIds = new[] { colleague.UserId } });
		using var response = await this._Http.SendAsync(request);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	[Fact]
	public async Task ItShouldNotRefuseAPermissionTheRoleAlreadyHas() {
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		var colleague = await this._SeedStaffAsync(StaffColleagueReachSpec._Other);
		var strongRole = await this._RoleOfAsync(colleague.UserId);

		using var request = new HttpRequestMessage(
			HttpMethod.Post, $"/staff/roles/{strongRole}/permissions/{StaffColleagueReachSpec._Other.Key}"
		).WithSessionToken(caller.Token);
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
	}

	[Fact]
	public async Task ItShouldAnswerNotFoundBeforeNotHeld() {
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		var colleague = await this._SeedStaffAsync(StaffColleagueReachSpec._Other);
		var strongRole = await this._RoleOfAsync(colleague.UserId);

		using var unknownKey = new HttpRequestMessage(
			HttpMethod.Post, $"/staff/roles/{strongRole}/permissions/no.such.permission"
		).WithSessionToken(caller.Token);
		using var unknownRole = new HttpRequestMessage(
			HttpMethod.Post, $"/staff/roles/{Guid.NewGuid()}/users/assign"
		).WithSessionToken(caller.Token);
		unknownRole.Content = JsonContent.Create(new { userIds = new[] { colleague.UserId } });

		using var keyResponse = await this._Http.SendAsync(unknownKey);
		using var roleResponse = await this._Http.SendAsync(unknownRole);

		keyResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		roleResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldListAColleagueWithPermissionsTheCallerDoesNotHoldWhenTakingARoleByList(bool stronger) {
		var caller = await this._SeedStaffAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		var colleague = stronger
			? await this._SeedStaffAsync(StaffColleagueReachSpec._Other)
			: await this._SeedStaffAsync(AppPermissions.Staff.Roles.UPDATE_FOR_STAFF);
		var role = await this._RoleOfAsync(colleague.UserId);

		using var request = new HttpRequestMessage(HttpMethod.Post, $"/staff/roles/{role}/users/unassign")
			.WithSessionToken(caller.Token);
		request.Content = JsonContent.Create(new { userIds = new[] { colleague.UserId } });
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		using var body = System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		body.RootElement.GetProperty("failedCount").GetInt32().Should().Be(stronger ? 1 : 0);
	}

	private static Permission _RoutePermission(Act act) {
		return act == Act.ChangeEmail
			? AppPermissions.Staff.Users.UPDATE_EMAIL_FOR_STAFF
			: AppPermissions.Staff.Users.SUSPEND_FOR_STAFF;
	}

	private async Task<HttpResponseMessage> _SendAsync(Act act, string token, Guid targetUserId) {
		using var request = act == Act.ChangeEmail
			? new HttpRequestMessage(HttpMethod.Patch, $"/staff/users/{targetUserId}/email")
			: new HttpRequestMessage(HttpMethod.Post, $"/staff/users/{targetUserId}/suspend");
		_ = request.WithSessionToken(token);
		if (act == Act.ChangeEmail) {
			request.Content = JsonContent.Create(new { email = $"reach-{Guid.NewGuid():N}@example.com" });
		}
		return await this._Http.SendAsync(request);
	}

	private async Task<Guid> _InviteAsAdminAsync() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var roleId = await this._SeedRoleAsync(StaffColleagueReachSpec._Other);
		using var request = new HttpRequestMessage(HttpMethod.Post, "/staff/invitations/")
			.WithSessionToken(token);
		request.Content = JsonContent.Create(new { email = $"reach-{Guid.NewGuid():N}@example.com", roleId });
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Created);
		await using var db = this._Fixture.OpenDb();
		return await db.Context.Invitation
			.Where(i => i.Scope == PublyApp.Api.Modules.Invitations.Entities.InvitationScope.Staff)
			.OrderByDescending(i => i.CreatedAt)
			.Select(i => i.Id ?? Guid.Empty)
			.FirstAsync();
	}

	private async Task<Guid> _RoleOfAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from uar in db.Context.UserAccountRole
			join ua in db.Context.UserAccount on uar.UserAccountId equals ua.Id
			where ua.UserId == userId
			select uar.RoleId
		).FirstAsync();
	}

	private async Task<Guid> _SeedRoleAsync(params Permission[] permissions) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole($"reach-role-{Guid.NewGuid():N}", "Test-only role");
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

	private async Task<(string Token, Guid UserId)> _SeedStaffAsync(params Permission[] permissions) {
		var email = $"reach-{Guid.NewGuid():N}@example.com";
		var roleId = await this._SeedRoleAsync(permissions);
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = "Reach",
			LastName = "Staff",
			IsVerified = true,
			Status = UserStatus.Active,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateStaffAccount(user.GetRequiredId());
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = account.GetRequiredId(),
			RoleId = roleId,
		});
		_ = await db.Context.SaveChangesAsync();
		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), user.GetRequiredId());
	}
}
