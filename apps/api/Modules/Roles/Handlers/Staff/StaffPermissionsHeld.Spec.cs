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

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// A caller gives only permissions they hold: creating a staff role, adding a permission to
/// it, and giving it to people (directly, by user list, or by invitation) all ask for the same
/// rule as giving a role in an organisation. Each caller holds the route permission only, so a
/// 403 here can only come from that rule.
/// </summary>
public sealed class StaffPermissionsHeldSpec : IClassFixture<ApiFixture> {
	private static readonly Permission _NotHeld = AppPermissions.Staff.Users.UPDATE_FOR_TENANT;

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffPermissionsHeldSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public enum Route {
		CreateRole,
		AddPermissionToRole,
		GiveRoleToUsers,
		ReplaceUserRoles,
		InviteWithRole,
		BulkInviteWithRole,
	}

	[Theory]
	[InlineData(Route.CreateRole)]
	[InlineData(Route.AddPermissionToRole)]
	[InlineData(Route.GiveRoleToUsers)]
	[InlineData(Route.ReplaceUserRoles)]
	[InlineData(Route.InviteWithRole)]
	[InlineData(Route.BulkInviteWithRole)]
	public async Task ItShouldRefuseAPermissionTheCallerDoesNotHold(Route route) {
		var (token, userId, routePermission) = await this._SeedCallerAsync(route);
		// The role to extend must not carry the permission yet: a row already there gives nothing new.
		var roleId = await this._SeedRoleWithAsync(
			route == Route.AddPermissionToRole ? AppPermissions.Staff.Roles.GET_FOR_STAFF : StaffPermissionsHeldSpec._NotHeld
		);

		using var response = await this._SendAsync(route, token, userId, roleId, StaffPermissionsHeldSpec._NotHeld);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotGiveRoleWithUnheldPermissions);
		routePermission.Should().NotBe(StaffPermissionsHeldSpec._NotHeld.Key);
		(await this._HoldsAsync(userId, StaffPermissionsHeldSpec._NotHeld)).Should().BeFalse();
	}

	[Theory]
	[InlineData(Route.CreateRole)]
	[InlineData(Route.AddPermissionToRole)]
	[InlineData(Route.GiveRoleToUsers)]
	[InlineData(Route.ReplaceUserRoles)]
	[InlineData(Route.InviteWithRole)]
	[InlineData(Route.BulkInviteWithRole)]
	public async Task ItShouldAllowAPermissionTheCallerHolds(Route route) {
		var (token, userId, routePermission) = await this._SeedCallerAsync(route);
		var held = AppPermissions.Staff.Roles.GET_FOR_STAFF;
		await this._GrantAsync(userId, held);
		var roleId = await this._SeedRoleWithAsync(held);

		using var response = await this._SendAsync(route, token, userId, roleId, held);

		response.IsSuccessStatusCode.Should().BeTrue(
			$"holding {routePermission} and {held.Key} is enough, got {(int)response.StatusCode}"
		);
	}

	[Theory]
	[InlineData(Route.CreateRole)]
	[InlineData(Route.AddPermissionToRole)]
	public async Task ItShouldAllowAFullAccessCallerToGiveAnyPermission(Route route) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var roleId = await this._SeedRoleWithAsync(AppPermissions.Staff.Roles.GET_FOR_STAFF);

		using var response = await this._SendAsync(
			route, token, Guid.NewGuid(), roleId, StaffPermissionsHeldSpec._NotHeld
		);

		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
	}

	private async Task<HttpResponseMessage> _SendAsync(
		Route route, string token, Guid callerUserId, Guid roleId, Permission permission
	) {
		var email = $"held-{Guid.NewGuid():N}@example.com";
		HttpRequestMessage request;
		switch (route) {
			case Route.CreateRole:
				request = new HttpRequestMessage(HttpMethod.Post, "/staff/roles/");
				request.Content = JsonContent.Create(new {
					name = $"held-{Guid.NewGuid():N}",
					permissions = new[] { permission.Key },
					emails = new[] { email },
				});
				break;
			case Route.AddPermissionToRole:
				request = new HttpRequestMessage(
					HttpMethod.Post, $"/staff/roles/{roleId}/permissions/{permission.Key}"
				);
				break;
			case Route.GiveRoleToUsers:
				request = new HttpRequestMessage(HttpMethod.Post, $"/staff/roles/{roleId}/users/assign");
				request.Content = JsonContent.Create(new { userIds = new[] { callerUserId } });
				break;
			case Route.ReplaceUserRoles:
				request = new HttpRequestMessage(HttpMethod.Put, $"/staff/users/{callerUserId}/roles");
				request.Content = JsonContent.Create(new { roleIds = new[] { roleId } });
				break;
			case Route.InviteWithRole:
				request = new HttpRequestMessage(HttpMethod.Post, "/staff/invitations/");
				request.Content = JsonContent.Create(new { email, roleId });
				break;
			case Route.BulkInviteWithRole:
				request = new HttpRequestMessage(HttpMethod.Post, "/staff/invitations/bulk");
				request.Content = JsonContent.Create(new {
					invitations = new[] { new { email, roleIds = new[] { roleId } } },
				});
				break;
			default:
				throw new ArgumentOutOfRangeException(nameof(route), route, null);
		}
		using (request) {
			_ = request.WithSessionToken(token);
			return await this._Http.SendAsync(request);
		}
	}

	private static Permission _RoutePermission(Route route) {
		return route switch {
			Route.CreateRole => AppPermissions.Staff.Roles.CREATE_FOR_STAFF,
			Route.AddPermissionToRole or Route.GiveRoleToUsers => AppPermissions.Staff.Roles.UPDATE_FOR_STAFF,
			Route.ReplaceUserRoles => AppPermissions.Staff.Users.UPDATE_ROLES_FOR_STAFF,
			Route.InviteWithRole or Route.BulkInviteWithRole => AppPermissions.Staff.Invitations.CREATE_FOR_STAFF,
			_ => throw new ArgumentOutOfRangeException(nameof(route), route, null),
		};
	}

	private async Task<(string Token, Guid UserId, string RoutePermission)> _SeedCallerAsync(Route route) {
		var routePermission = StaffPermissionsHeldSpec._RoutePermission(route);
		var email = $"held-caller-{Guid.NewGuid():N}@example.com";
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = "Held",
			LastName = "Caller",
			IsVerified = true,
			Status = UserStatus.Active,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateStaffAccount(user.GetRequiredId());
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		await this._GrantAsync(user.GetRequiredId(), routePermission);
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		return (token, user.GetRequiredId(), routePermission.Key);
	}

	private async Task _GrantAsync(Guid userId, Permission permission) {
		await using var db = this._Fixture.OpenDb();
		var accountId = await db.Context.UserAccount
			.Where(a => a.UserId == userId && a.Scope == AccountScope.Staff)
			.Select(a => a.Id)
			.SingleAsync();
		var roleId = await this._SeedRoleWithAsync(permission);
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = accountId ?? Guid.Empty,
			RoleId = roleId,
		});
		_ = await db.Context.SaveChangesAsync();
	}

	private async Task<Guid> _SeedRoleWithAsync(Permission permission) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole($"held-role-{Guid.NewGuid():N}", "Test-only role");
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		_ = db.Context.RolePermission.Add(new RolePermission {
			RoleId = role.GetRequiredId(),
			PermissionKey = permission.Key,
		});
		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<bool> _HoldsAsync(Guid userId, Permission permission) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from uar in db.Context.UserAccountRole
			join ua in db.Context.UserAccount on uar.UserAccountId equals ua.Id
			join rp in db.Context.RolePermission on uar.RoleId equals rp.RoleId
			where ua.UserId == userId && rp.PermissionKey == permission.Key
			select rp.RoleId
		).AnyAsync();
	}
}
