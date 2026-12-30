using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// Removing a role follows the same rule as giving it: the full-access role is only handed over
/// or taken back by a full-access staff member, while the route permissions alone are enough
/// for an ordinary role.
/// </summary>
public sealed class UnassignTenantRoleUserGuardSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public UnassignTenantRoleUserGuardSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldRefuseAStaffMemberWithoutFullAccessOnTheFullAccessRole() {
		var (tenantId, roleId, holders) = await this._SeedFullAccessRoleAsync(2);
		var token = await this._LimitedTokenAsync();

		using var response = await this._UnassignAsync(token, tenantId, roleId, holders[0]);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		var problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.FullAccessRoleAssignmentRefused);
		(await this._CountHoldersAsync(roleId)).Should().Be(2);
	}

	[Fact]
	public async Task ItShouldLetAFullAccessStaffMemberRemoveAHolderOfTheFullAccessRole() {
		var (tenantId, roleId, holders) = await this._SeedFullAccessRoleAsync(2);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._UnassignAsync(token, tenantId, roleId, holders[0]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._CountHoldersAsync(roleId)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldStillProtectTheLastHolderFromAFullAccessStaffMember() {
		var (tenantId, roleId, holders) = await this._SeedFullAccessRoleAsync(1);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._UnassignAsync(token, tenantId, roleId, holders[0]);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		var problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.CannotRemoveLastAdmin);
		(await this._CountHoldersAsync(roleId)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldKeepAnOrdinaryRoleOpenToTheRoutePermissions() {
		var tenantId = await this._TenantIdAsync();
		var role = Role.CreateTenantRole(tenantId, "Ordinary " + Guid.NewGuid().ToString("N")[..8], "Guard spec");
		role.ValidateRoleType();
		var holder = await this._CreateMemberAsync(tenantId);
		await using (var db = this._Fixture.OpenDb()) {
			_ = db.Context.Role.Add(role);
			_ = await db.Context.SaveChangesAsync();
			_ = db.Context.UserAccountRole.Add(new UserAccountRole { UserAccountId = holder, RoleId = role.GetRequiredId() });
			_ = await db.Context.SaveChangesAsync();
		}
		var token = await this._LimitedTokenAsync();

		using var response = await this._UnassignAsync(token, tenantId, role.GetRequiredId(), holder);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._CountHoldersAsync(role.GetRequiredId())).Should().Be(0);
	}

	private async Task<HttpResponseMessage> _UnassignAsync(string token, Guid tenantId, Guid roleId, Guid accountId) {
		return await this._Http.SendWithSessionAsync(
			HttpMethod.Delete,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Roles.ForTenantAsStaff.RootFn(tenantId.ToString()),
				Routes.Roles.ForTenantAsStaff.Users.UpsertFn(roleId.ToString(), accountId.ToString())
			),
			token
		);
	}

	private async Task<Guid> _TenantIdAsync() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		return await TenantTestHelper.GetTenantIdByNameAsync(this._Http, token, SeedConstants.Tenants.TechStartName);
	}

	// A fresh full-access role of the tenant with exactly `count` holders, so "last holder"
	// does not depend on what other specs seeded.
	private async Task<(Guid TenantId, Guid RoleId, List<Guid> Holders)> _SeedFullAccessRoleAsync(int count) {
		var tenantId = await this._TenantIdAsync();
		var role = Role.CreateTenantRole(
			tenantId, "Owner-like " + Guid.NewGuid().ToString("N")[..8], "Guard spec", isFullAccess: true
		);
		role.ValidateRoleType();
		var holders = new List<Guid>();
		for (var i = 0; i < count; i++) {
			holders.Add(await this._CreateMemberAsync(tenantId));
		}
		await using var db = this._Fixture.OpenDb();
		await this._ClearOtherFullAccessHoldersAsync(tenantId);
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var holder in holders) {
			_ = db.Context.UserAccountRole.Add(new UserAccountRole { UserAccountId = holder, RoleId = role.GetRequiredId() });
		}
		_ = await db.Context.SaveChangesAsync();
		return (tenantId, role.GetRequiredId(), holders);
	}

	private async Task _ClearOtherFullAccessHoldersAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		_ = await db.Context.Database.ExecuteSqlAsync($"""
			DELETE FROM user_account_roles WHERE role_id IN (
				SELECT id FROM roles WHERE tenant_id = {tenantId} AND is_full_access)
			""");
	}

	private async Task<Guid> _CreateMemberAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"guard-{Guid.NewGuid().ToString("N")[..10]}@example.com",
			Password = "hash",
			FirstName = "Guard",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		return account.GetRequiredId();
	}

	private async Task<int> _CountHoldersAsync(Guid roleId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.UserAccountRole.CountAsync(link => link.RoleId == roleId);
	}

	// Both route permissions and nothing else: a 403 can only come from the full-access guard.
	private async Task<string> _LimitedTokenAsync() {
		var email = $"limited-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email);
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount
			.FirstAsync(a => a.UserId == userId && a.Scope == AccountScope.Staff && !a.IsDeleted);
		var role = Role.CreateStaffRole("limited-" + Guid.NewGuid().ToString("N")[..8], "Guard spec actor");
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var key in new[] {
			AppPermissions.Staff.Roles.UPDATE_FOR_TENANT.Key,
			AppPermissions.Staff.Users.UPDATE_FOR_TENANT.Key,
		}) {
			_ = db.Context.RolePermission.Add(new RolePermission { RoleId = role.GetRequiredId(), PermissionKey = key });
		}
		_ = db.Context.UserAccountRole.Add(new UserAccountRole { UserAccountId = account.GetRequiredId(), RoleId = role.GetRequiredId() });
		_ = await db.Context.SaveChangesAsync();
		return await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
	}
}
