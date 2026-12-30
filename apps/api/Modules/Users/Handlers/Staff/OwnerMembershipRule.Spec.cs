using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// Only a staff member with full access suspends, reactivates, removes or unlinks a member who
/// has full access in the organisation concerned (or suspends the whole person). Every other
/// member stays in reach of the staff member who may manage members.
/// </summary>
public sealed class OwnerMembershipRuleSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public OwnerMembershipRuleSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public enum Act {
		Remove,
		BulkRemove,
		Suspend,
		Reactivate,
		UnlinkCompanies,
		SuspendCompanies,
		ReactivateCompanies,
		SuspendPerson,
		ReactivatePerson,
	}

	private static bool _Bulk(Act act) {
		return act is Act.BulkRemove or Act.UnlinkCompanies or Act.SuspendCompanies or Act.ReactivateCompanies;
	}

	private static bool _NeedsSuspended(Act act) {
		return act is Act.Reactivate or Act.ReactivateCompanies or Act.ReactivatePerson;
	}

	[Theory]
	[InlineData(Act.Remove)]
	[InlineData(Act.BulkRemove)]
	[InlineData(Act.Suspend)]
	[InlineData(Act.Reactivate)]
	[InlineData(Act.UnlinkCompanies)]
	[InlineData(Act.SuspendCompanies)]
	[InlineData(Act.ReactivateCompanies)]
	[InlineData(Act.SuspendPerson)]
	[InlineData(Act.ReactivatePerson)]
	public async Task ItShouldRefuseAStaffMemberWithoutFullAccessOnAnOwner(Act act) {
		var tenantId = await this._TenantAsync();
		var userId = await this._SeedMemberAsync(tenantId, owner: true, suspended: OwnerMembershipRuleSpec._NeedsSuspended(act));
		var token = await this._LimitedTokenAsync();

		var before = await this._StateAsync(tenantId, userId);

		using var response = await this._SendAsync(act, token, tenantId, userId);

		await OwnerMembershipRuleSpec._AssertRefusedAsync(act, response);
		(await this._StateAsync(tenantId, userId)).Should().Be(before, "a refused act leaves the account as it was");
	}

	[Theory]
	[InlineData(Act.Remove)]
	[InlineData(Act.BulkRemove)]
	[InlineData(Act.Suspend)]
	[InlineData(Act.Reactivate)]
	[InlineData(Act.UnlinkCompanies)]
	[InlineData(Act.SuspendCompanies)]
	[InlineData(Act.ReactivateCompanies)]
	[InlineData(Act.SuspendPerson)]
	[InlineData(Act.ReactivatePerson)]
	public async Task ItShouldLetAStaffMemberWithoutFullAccessActOnAPlainMember(Act act) {
		var tenantId = await this._TenantAsync();
		var userId = await this._SeedMemberAsync(tenantId, owner: false, suspended: OwnerMembershipRuleSpec._NeedsSuspended(act));
		var token = await this._LimitedTokenAsync();

		using var response = await this._SendAsync(act, token, tenantId, userId);

		await OwnerMembershipRuleSpec._AssertDoneAsync(response);
	}

	[Theory]
	[InlineData(Act.Remove)]
	[InlineData(Act.BulkRemove)]
	[InlineData(Act.Suspend)]
	[InlineData(Act.Reactivate)]
	[InlineData(Act.UnlinkCompanies)]
	[InlineData(Act.SuspendCompanies)]
	[InlineData(Act.ReactivateCompanies)]
	[InlineData(Act.SuspendPerson)]
	[InlineData(Act.ReactivatePerson)]
	public async Task ItShouldLetAFullAccessStaffMemberActOnAnOwner(Act act) {
		var tenantId = await this._TenantAsync();
		var userId = await this._SeedMemberAsync(tenantId, owner: true, suspended: OwnerMembershipRuleSpec._NeedsSuspended(act));
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._SendAsync(act, token, tenantId, userId);

		await OwnerMembershipRuleSpec._AssertDoneAsync(response);
	}

	[Fact]
	public async Task ItShouldUseTheOrganisationConcernedForAnOwnerElsewhere() {
		var tenantId = await this._TenantAsync();
		var userId = await this._SeedMemberAsync(tenantId, owner: false, suspended: false);
		await this._MakeOwnerElsewhereAsync(userId, tenantId);
		var token = await this._LimitedTokenAsync();

		using var response = await this._SendAsync(Act.Remove, token, tenantId, userId);

		await OwnerMembershipRuleSpec._AssertDoneAsync(response);
	}

	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldAskForFullAccessToCancelAnInvitationToAnOwner(bool toOwner) {
		var adminToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._TenantAsync();
		var email = $"invited-{Guid.NewGuid():N}@example.com";
		Guid[] roleIds = [];
		if (toOwner) {
			await using var roleDb = this._Fixture.OpenDb();
			roleIds = [await FullAccessRoleTestHelper.EnsureTenantRoleAsync(roleDb.Context, tenantId)];
		}
		using (var invite = new HttpRequestMessage(HttpMethod.Post, $"/staff/tenants/{tenantId}/users/invitations").WithSessionToken(adminToken)) {
			invite.Content = JsonContent.Create(new { email, roleIds });
			using var created = await this._Http.SendAsync(invite);
			created.StatusCode.Should().Be(HttpStatusCode.Created);
		}
		Guid invitationId;
		await using (var db = this._Fixture.OpenDb()) {
			invitationId = await db.Context.Invitation.Where(i => i.Email == email).Select(i => i.GetRequiredId()).SingleAsync();
		}
		var limited = await this._LimitedTokenAsync(AppPermissions.Staff.Invitations.REVOKE_FOR_TENANT);

		using var request = new HttpRequestMessage(HttpMethod.Delete, $"/staff/tenants/{tenantId}/invitations/{invitationId}").WithSessionToken(limited);
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(toOwner ? HttpStatusCode.Forbidden : HttpStatusCode.OK);
	}

	private async Task<(bool IsDeleted, AccountStatus AccountStatus, UserStatus UserStatus)> _StateAsync(Guid tenantId, Guid userId) {
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount
			.IgnoreQueryFilters()
			.Where(a => a.UserId == userId && a.TenantId == tenantId)
			.Select(a => new { a.IsDeleted, a.Status })
			.FirstAsync();
		var userStatus = await db.Context.User.Where(u => u.Id == userId).Select(u => u.Status).FirstAsync();
		return (account.IsDeleted, account.Status, userStatus);
	}

	private static async Task _AssertRefusedAsync(Act act, HttpResponseMessage response) {
		if (OwnerMembershipRuleSpec._Bulk(act)) {
			response.StatusCode.Should().Be(HttpStatusCode.OK);
			using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
			body.RootElement.GetProperty("failedCount").GetInt32().Should().Be(1);
			body.RootElement.GetProperty("succeededCount").GetInt32().Should().Be(0);
			body.RootElement.GetProperty("failedItems")[0].GetProperty("error").GetString()
				.Should().Be(ResponseKeys.CannotActOnOwner.Value);
			return;
		}

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(
			act is Act.SuspendPerson or Act.ReactivatePerson
				? ResponseKeys.FullAccessAccountProtected
				: ResponseKeys.CannotActOnOwner
		);
	}

	private static async Task _AssertDoneAsync(HttpResponseMessage response) {
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
		var text = await response.Content.ReadAsStringAsync();
		if (text.Contains("failedCount", StringComparison.Ordinal)) {
			using var body = JsonDocument.Parse(text);
			body.RootElement.GetProperty("failedCount").GetInt32().Should().Be(0);
		}
	}

	private async Task<HttpResponseMessage> _SendAsync(Act act, string token, Guid tenantId, Guid userId) {
		var (method, path, body) = act switch {
			Act.Remove => (HttpMethod.Delete, $"/staff/tenants/{tenantId}/users/{userId}", (object?)null),
			Act.BulkRemove => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/bulk-remove", new { userIds = new[] { userId } }),
			Act.Suspend => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/{userId}/suspend", null),
			Act.Reactivate => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/{userId}/reactivate", null),
			Act.UnlinkCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-remove", new { tenantIds = new[] { tenantId } }),
			Act.SuspendCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-suspend", new { tenantIds = new[] { tenantId } }),
			Act.ReactivateCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-reactivate", new { tenantIds = new[] { tenantId } }),
			Act.SuspendPerson => (HttpMethod.Post, $"/staff/tenant-users/{userId}/suspend", null),
			Act.ReactivatePerson => (HttpMethod.Post, $"/staff/tenant-users/{userId}/reactivate", null),
			_ => throw new ArgumentOutOfRangeException(nameof(act), act, null),
		};
		using var request = new HttpRequestMessage(method, path).WithSessionToken(token);
		if (body is not null) {
			request.Content = JsonContent.Create(body);
		}
		return await this._Http.SendAsync(request);
	}

	private async Task<Guid> _TenantAsync() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		return await TenantTestHelper.GetTenantIdByNameAsync(this._Http, token, SeedConstants.Tenants.AcmeName);
	}

	// A second owner is seeded with an owner target, so the last-owner rule never decides the answer.
	private async Task<Guid> _SeedMemberAsync(Guid tenantId, bool owner, bool suspended) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"member-{Guid.NewGuid():N}@example.com",
			Password = "hash",
			FirstName = "Target",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		account.Status = suspended ? AccountStatus.Suspended : AccountStatus.Active;
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		if (owner) {
			var roleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
			await FullAccessRoleTestHelper.AssignAsync(db.Context, account.GetRequiredId(), roleId);
			var second = new User {
				Email = $"second-{Guid.NewGuid():N}@example.com",
				Password = "hash",
				FirstName = "Second",
				LastName = "Owner",
				Status = UserStatus.Active,
				IsVerified = true,
			};
			_ = db.Context.User.Add(second);
			_ = await db.Context.SaveChangesAsync();
			var secondAccount = UserAccount.CreateTenantAccount(second.GetRequiredId(), tenantId);
			secondAccount.ValidateAccountType();
			_ = db.Context.UserAccount.Add(secondAccount);
			_ = await db.Context.SaveChangesAsync();
			await FullAccessRoleTestHelper.AssignAsync(db.Context, secondAccount.GetRequiredId(), roleId);
		}
		if (suspended) {
			user.Status = UserStatus.Suspended;
			_ = await db.Context.SaveChangesAsync();
		}
		return user.GetRequiredId();
	}

	private async Task _MakeOwnerElsewhereAsync(Guid userId, Guid notThisTenantId) {
		await using var db = this._Fixture.OpenDb();
		var other = await db.Context.Tenant.Where(t => t.Id != notThisTenantId && !t.IsDeleted).Select(t => t.GetRequiredId()).FirstAsync();
		var elsewhere = UserAccount.CreateTenantAccount(userId, other);
		elsewhere.ValidateAccountType();
		_ = db.Context.UserAccount.Add(elsewhere);
		_ = await db.Context.SaveChangesAsync();
		await FullAccessRoleTestHelper.AssignAsync(
			db.Context, elsewhere.GetRequiredId(), await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, other)
		);
	}

	// Only the permissions of the routes: a 403 can only come from the owner rule.
	private async Task<string> _LimitedTokenAsync(params Permission[] extra) {
		var email = $"limited-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email);
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount
			.FirstAsync(a => a.UserId == userId && a.Scope == AccountScope.Staff && !a.IsDeleted);
		var role = Role.CreateStaffRole("limited-" + Guid.NewGuid().ToString("N")[..8], "Owner rule spec actor");
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var permission in new[] { AppPermissions.Staff.Users.UPDATE_FOR_TENANT, AppPermissions.Staff.Users.DELETE_FOR_TENANT }.Concat(extra)) {
			_ = db.Context.RolePermission.Add(new RolePermission { RoleId = role.GetRequiredId(), PermissionKey = permission.Key });
		}
		_ = db.Context.UserAccountRole.Add(new UserAccountRole { UserAccountId = account.GetRequiredId(), RoleId = role.GetRequiredId() });
		_ = await db.Context.SaveChangesAsync();
		return await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
	}
}
