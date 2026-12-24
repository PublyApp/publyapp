using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Roles.Audit;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// #2935: editing, deleting and permission-toggling a staff role mutate rows that
/// carry no history of their own (role permissions are hard-deleted). Each route
/// must leave an audit entry naming the role, written in the same save as the change.
/// </summary>
public sealed class StaffRoleAuditSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public StaffRoleAuditSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldAuditTheFieldsChangedForAStaffRoleEdit() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var role = await this._CreateRoleAsync(token, "Audit Update Role");
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PatchRoleAsync(
			token,
			role.Id,
			new { name = "Audit Renamed Role", description = "Audited description" }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var entry = await this._LatestAuditAsync(
			RoleAuditActions.Staff.Role.Updated, startedAt, actorUserId, role.Id
		);
		if (entry is null) {
			throw new InvalidOperationException("The audit entry was not written");
		}
		entry.TargetId.Should().Be(role.Id);
		entry.Details.Should().Contain("\"RoleName\":\"Audit Renamed Role\"");
		entry.Details.Should().Contain("\"name\":");
		entry.Details.Should().Contain($"\"Old\":\"{role.Name}\"");
		entry.Details.Should().Contain("\"New\":\"Audit Renamed Role\"");
	}

	[Fact]
	public async Task ItShouldWriteNoAuditEntryWhenTheStaffRoleEditChangesNoField() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var role = await this._CreateRoleAsync(token, "Audit Same Role");
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PatchRoleAsync(token, role.Id, new { name = role.Name });

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._AuditRowsAsync(
			RoleAuditActions.Staff.Role.Updated, startedAt, actorUserId, role.Id
		)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldAuditTheDeletedStaffRoleWithItsName() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var role = await this._CreateRoleAsync(token, "Audit Delete Role");
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(
			HttpMethod.Delete,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Roles.ForStaff.Root,
				Routes.Roles.ForStaff.DeleteFn(role.Id.ToString())
			),
			token
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var entry = await this._LatestAuditAsync(
			RoleAuditActions.Staff.Role.Deleted, startedAt, actorUserId, role.Id
		);
		if (entry is null) {
			throw new InvalidOperationException("The audit entry was not written");
		}
		entry.TargetId.Should().Be(role.Id);
		entry.Details.Should().Contain($"\"RoleName\":\"{role.Name}\"");
	}

	[Fact]
	public async Task ItShouldAuditAnAssignedStaffRolePermissionOnlyWhenItChanges() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var role = await this._CreateRoleAsync(token, "Audit Assign Permission");
		var permissionKey = AppPermissions.Staff.Roles.GET_FOR_STAFF.Key;
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using (var first = await this._TogglePermissionAsync(
			token, role.Id, permissionKey, HttpMethod.Post
		)) {
			first.StatusCode.Should().Be(HttpStatusCode.NoContent);
		}

		using (var second = await this._TogglePermissionAsync(
			token, role.Id, permissionKey, HttpMethod.Post
		)) {
			second.StatusCode.Should().Be(HttpStatusCode.NoContent);
		}

		var rows = await this._AuditRowsAsync(
			RoleAuditActions.Staff.Role.Permissions.Assigned,
			startedAt,
			actorUserId,
			role.Id
		);
		rows.Should().ContainSingle().Which.TargetId.Should().Be(role.Id);
		rows[0].Details.Should().Contain($"\"PermissionKey\":\"{permissionKey}\"");
	}

	[Fact]
	public async Task ItShouldAuditAnUnassignedStaffRolePermission() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await this._ActorUserIdAsync();
		var permissionKey = AppPermissions.Staff.Roles.GET_FOR_STAFF.Key;
		var role = await this._CreateRoleAsync(
			token,
			"Audit Unassign Permission",
			permissionKey
		);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._TogglePermissionAsync(
			token, role.Id, permissionKey, HttpMethod.Delete
		);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		var entry = await this._LatestAuditAsync(
			RoleAuditActions.Staff.Role.Permissions.Unassigned, startedAt, actorUserId, role.Id
		);
		if (entry is null) {
			throw new InvalidOperationException("The audit entry was not written");
		}
		entry.TargetId.Should().Be(role.Id);
		entry.Details.Should().Contain($"\"PermissionKey\":\"{permissionKey}\"");
	}

	private async Task<Guid> _ActorUserIdAsync() {
		await using var db = this._Fixture.OpenDb();
		var actor = await db.Context.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.FirstAsync();
		return actor.GetRequiredId();
	}

	private async Task<CreatedRole> _CreateRoleAsync(
		string token,
		string namePrefix,
		params string[] permissions
	) {
		var body = new {
			name = $"{namePrefix} {Guid.NewGuid().ToString("N")[..8]}",
			description = "Created by the staff role audit spec",
			permissions = permissions.Length > 0
				? permissions
				: [AppPermissions.Staff.Roles.LIST_FOR_STAFF.Key],
			emails = Array.Empty<string>(),
		};
		using var response = await this._SendJsonAsync(
			HttpMethod.Post,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Roles.ForStaff.Root,
				Routes.Roles.ForStaff.Create
			),
			token,
			JsonContent.Create(body)
		);
		response.StatusCode.Should().Be(HttpStatusCode.Created);
		var created = await response.Content.ReadFromJsonAsync<StaffRoleCreatedResponse>();
		created.Should().NotBeNull();
		if (created is null) {
			throw new InvalidOperationException(
				"Failed to deserialize the created staff role payload"
			);
		}
		return new CreatedRole(created.RoleId, created.Name);
	}

	private async Task<HttpResponseMessage> _PatchRoleAsync(
		string token,
		Guid roleId,
		object body
	) {
		return await this._SendJsonAsync(
			HttpMethod.Patch,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Roles.ForStaff.Root,
				Routes.Roles.ForStaff.UpdateFn(roleId.ToString())
			),
			token,
			JsonContent.Create(body)
		);
	}

	private async Task<HttpResponseMessage> _TogglePermissionAsync(
		string token,
		Guid roleId,
		string permissionKey,
		HttpMethod method
	) {
		return await this._SendAsync(
			method,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Roles.ForStaff.Root,
				Routes.Roles.ForStaff.Permissions.UpsertFn(
					roleId.ToString(),
					permissionKey
				)
			),
			token
		);
	}

	private async Task<HttpResponseMessage> _SendJsonAsync(
		HttpMethod method,
		string url,
		string token,
		HttpContent content
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token);
		request.Content = content;
		return await this._Http.SendAsync(request);
	}

	private async Task<HttpResponseMessage> _SendAsync(
		HttpMethod method,
		string url,
		string token
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token);
		return await this._Http.SendAsync(request);
	}

	private async Task<AuditLog?> _LatestAuditAsync(
		string action,
		DateTime startedAt,
		Guid actorUserId,
		Guid targetId
	) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.AuditLog
			.AsNoTracking()
			.Where(log => log.Action == action
				&& log.UserId == actorUserId
				&& log.TargetId == targetId
				&& log.CreatedAt >= startedAt)
			.OrderByDescending(log => log.CreatedAt)
			.FirstOrDefaultAsync();
	}

	private async Task<List<AuditLog>> _AuditRowsAsync(
		string action,
		DateTime startedAt,
		Guid actorUserId,
		Guid targetId
	) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.AuditLog
			.AsNoTracking()
			.Where(log => log.Action == action
				&& log.UserId == actorUserId
				&& log.TargetId == targetId
				&& log.CreatedAt >= startedAt)
			.ToListAsync();
	}

	private sealed record CreatedRole(Guid Id, string Name);

	private sealed record StaffRoleCreatedResponse {
		public Guid RoleId { get; init; }
		public string Name { get; init; } = string.Empty;
	}
}
