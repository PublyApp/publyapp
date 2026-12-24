using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// #2935: replacing a staff member's roles removes or adds junction rows, and the
/// junction rows are the only membership state. The audit trail is their only history,
/// so every added and removed role must leave a named entry written by the same Save.
/// </summary>
public sealed class UpdateStaffUserRolesAuditSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public UpdateStaffUserRolesAuditSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAuditEveryAddedRoleAndEveryRemovedRoleWithTheActor() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var targetUserId = await this._SeedStaffUserAsync();
		var kept = await this._SeedStaffRoleAsync("Audit Kept Role");
		var dropped = await this._SeedStaffRoleAsync("Audit Dropped Role");
		var added = await this._SeedStaffRoleAsync("Audit Added Role");
		await this._AssignRolesAsync(targetUserId, kept, dropped);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PutRolesAsync(token, targetUserId, [kept, added]);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var assigned = await this._AuditEntriesAsync(
			RoleAuditActions.Staff.Role.User.Assigned,
			startedAt,
			actorUserId,
			added
		);
		assigned.Should().ContainSingle().Which.TargetId.Should().Be(added);
		assigned[0].Details.Should().Contain("\"RoleName\":\"Audit Added Role\"");
		assigned[0].Details.Should().Contain($"\"UserId\":\"{targetUserId}\"");

		var unassigned = await this._AuditEntriesAsync(
			RoleAuditActions.Staff.Role.User.Unassigned,
			startedAt,
			actorUserId,
			dropped
		);
		unassigned.Should().ContainSingle().Which.TargetId.Should().Be(dropped);
		unassigned[0].Details.Should().Contain("\"RoleName\":\"Audit Dropped Role\"");
	}

	[Fact]
	public async Task ItShouldWriteNoAuditEntryWhenTheRoleSetIsUnchanged() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var targetUserId = await this._SeedStaffUserAsync();
		var role = await this._SeedStaffRoleAsync("Audit Unchanged Role");
		await this._AssignRolesAsync(targetUserId, role);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PutRolesAsync(token, targetUserId, [role]);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._AuditEntriesAsync(
			RoleAuditActions.Staff.Role.User.Assigned,
			startedAt,
			actorUserId,
			role
		)).Should().BeEmpty();
		(await this._AuditEntriesAsync(
			RoleAuditActions.Staff.Role.User.Unassigned,
			startedAt,
			actorUserId,
			role
		)).Should().BeEmpty();
	}

	private async Task<Guid> _ActorUserIdAsync() {
		await using var db = this._Fixture.OpenDb();
		var actor = await db.Context.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.FirstAsync();
		return actor.GetRequiredId();
	}

	private async Task<Guid> _SeedStaffUserAsync() {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"staff-role-audit-{Guid.NewGuid():N}@example.com",
			Password = "hashed-password",
			FirstName = "Audit",
			LastName = "Target",
			IsVerified = true,
			Status = UserStatus.Active,
		};
		_ = await db.Context.User.AddAsync(user);
		await db.Context.SaveChangesAsync();
		_ = await db.Context.UserAccount.AddAsync(
			UserAccount.CreateStaffAccount(user.GetRequiredId())
		);
		await db.Context.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private async Task<Guid> _SeedStaffRoleAsync(string name) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole(name);
		role.ValidateRoleType();
		_ = await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task _AssignRolesAsync(Guid userId, params Guid[] roleIds) {
		await using var db = this._Fixture.OpenDb();
		var accountId = await (
			from account in db.Context.UserAccount
			where account.UserId == userId && account.Scope == AccountScope.Staff
			select account.GetRequiredId()
		).SingleAsync();
		foreach (var roleId in roleIds) {
			_ = await db.Context.UserAccountRole.AddAsync(
				new UserAccountRole { UserAccountId = accountId, RoleId = roleId }
			);
		}

		await db.Context.SaveChangesAsync();
	}

	private async Task<HttpResponseMessage> _PutRolesAsync(
		string token,
		Guid userId,
		Guid[] roleIds
	) {
		var url = PathUtils.Join(
			Routes.Staff.Root,
			Routes.Users.ForStaff.Root,
			Routes.Users.ForStaff.Roles.UpdateFn(userId.ToString())
		);
		using var request = new HttpRequestMessage(HttpMethod.Put, url)
			.WithSessionToken(token);
		request.Content = JsonContent.Create(new { roleIds });
		return await this._Http.SendAsync(request);
	}

	private async Task<List<(Guid? TargetId, string? Details)>> _AuditEntriesAsync(
		string action,
		DateTime startedAt,
		Guid actorUserId,
		Guid targetId
	) {
		await using var db = this._Fixture.OpenDb();
		var rows = await db.Context.AuditLog
			.AsNoTracking()
			.Where(log => log.Action == action
				&& log.UserId == actorUserId
				&& log.TargetId == targetId
				&& log.CreatedAt >= startedAt)
			.Select(log => new { log.TargetId, log.Details })
			.ToListAsync();
		return rows
			.Select(row => (row.TargetId, row.Details))
			.ToList();
	}
}
