using System.Net;
using System.Text.Json;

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
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// Bulk twin of the single tenant-role assign: every rule below is one the single call
/// (<c>TenantRoleUsersAsStaff.Spec</c>) already enforces, proven again on the bulk route.
/// The API keeps no session or permission cache (permissions are read per request), so there
/// is nothing to clear and nothing to assert on that side.
/// </summary>
public sealed class BulkAssignTenantRoleUsersAsStaffSpec : IClassFixture<ApiFixture> {
	private static readonly JsonSerializerOptions _Json = new(JsonSerializerDefaults.Web);

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public BulkAssignTenantRoleUsersAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _GetBulkUrl(string tenantId, string roleId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForTenantAsStaff.RootFn(tenantId),
			Routes.Roles.ForTenantAsStaff.Users.AssignFn(roleId)
		);
	}

	private static string _GetSingleUrl(string tenantId, string roleId, string accountId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForTenantAsStaff.RootFn(tenantId),
			Routes.Roles.ForTenantAsStaff.Users.UpsertFn(roleId, accountId)
		);
	}

	private async Task<HttpResponseMessage> _BulkAsync(
		string? token,
		Guid tenantId,
		Guid roleId,
		params Guid[] accountIds
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			BulkAssignTenantRoleUsersAsStaffSpec._GetBulkUrl(tenantId.ToString(), roleId.ToString())
		);
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		request.Content = JsonContent.Create(new {
			userAccountIds = accountIds.Select(id => id.ToString()).ToArray(),
		});
		return await this._Http.SendAsync(request);
	}

	private static async Task<BulkResponse> _ReadAsync(HttpResponseMessage response) {
		var body = await response.Content.ReadFromJsonAsync<BulkResponse>();
		Assert.NotNull(body);
		return body;
	}

	// ---------------------------------------------------------------------------------------
	// Permissions: the pair of the single assign (AND), then the full-access limit
	// ---------------------------------------------------------------------------------------

	[Fact]
	public async Task ItShouldReturnUnauthorizedWithoutSession() {
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);

		using var response = await this._BulkAsync(null, tenantId, Guid.NewGuid(), Guid.NewGuid());
		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Theory]
	[InlineData(false, false)]
	[InlineData(true, false)]
	[InlineData(false, true)]
	public async Task ItShouldReturnForbiddenUnlessStaffHoldsBothPermissions(
		bool holdsRolesPermission,
		bool holdsUsersPermission
	) {
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var accountId = await this._CreateTenantMemberAsync(tenantId);
		var keys = new List<string>();
		if (holdsRolesPermission) {
			keys.Add(AppPermissions.Staff.Roles.UPDATE_FOR_TENANT.Key);
		}
		if (holdsUsersPermission) {
			keys.Add(AppPermissions.Staff.Users.UPDATE_FOR_TENANT.Key);
		}
		var token = await this._CreateStaffTokenWithPermissionsAsync("bulk-perm", [.. keys]);

		using var response = await this._BulkAsync(token, tenantId, roleId, accountId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._CountAssignmentsAsync(accountId, roleId)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldAssignForStaffWithBothPermissions() {
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var accountId = await this._CreateTenantMemberAsync(tenantId);
		var token = await this._CreateStaffTokenWithPermissionsAsync(
			"bulk-both",
			AppPermissions.Staff.Roles.UPDATE_FOR_TENANT.Key,
			AppPermissions.Staff.Users.UPDATE_FOR_TENANT.Key
		);

		using var response = await this._BulkAsync(token, tenantId, roleId, accountId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._CountAssignmentsAsync(accountId, roleId)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldRefuseTheFullAccessRoleToAnActorWithoutFullAccess() {
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var ownerRoleId = await this._GetTenantFullAccessRoleIdAsync(tenantId);
		var accountId = await this._CreateTenantMemberAsync(tenantId);
		var token = await this._CreateStaffTokenWithPermissionsAsync(
			"bulk-weak",
			AppPermissions.Staff.Roles.UPDATE_FOR_TENANT.Key,
			AppPermissions.Staff.Users.UPDATE_FOR_TENANT.Key
		);

		using var response = await this._BulkAsync(token, tenantId, ownerRoleId, accountId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		var problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.FullAccessRoleAssignmentRefused);
		(await this._CountAssignmentsAsync(accountId, ownerRoleId)).Should().Be(0);
		(await this._CountAuditLogsAsync(ownerRoleId)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldAllowTheFullAccessRoleToAFullAccessActor() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var ownerRoleId = await this._GetTenantFullAccessRoleIdAsync(tenantId);
		var accountId = await this._CreateTenantMemberAsync(tenantId);

		using var response = await this._BulkAsync(token, tenantId, ownerRoleId, accountId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._CountAssignmentsAsync(accountId, ownerRoleId)).Should().Be(1);
	}

	// ---------------------------------------------------------------------------------------
	// Input: malformed ids, empty list, duplicates, too many
	// ---------------------------------------------------------------------------------------

	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldReturnBadRequestForMalformedRouteIds(bool malformedTenant) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var valid = Guid.NewGuid().ToString();
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			BulkAssignTenantRoleUsersAsStaffSpec._GetBulkUrl(
				malformedTenant ? "not-a-guid" : valid,
				malformedTenant ? valid : "not-a-guid"
			)
		).WithSessionToken(token);
		request.Content = JsonContent.Create(new { userAccountIds = new[] { Guid.NewGuid() } });

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		var problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.MalformedId);
	}

	[Fact]
	public async Task ItShouldReturnValidationProblemForAnEmptyList() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);

		using var response = await this._BulkAsync(token, tenantId, roleId);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task ItShouldAcceptTwoHundredIdsAndRefuseTwoHundredAndOne() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);

		using var tooMany = await this._BulkAsync(
			token, tenantId, roleId,
			[.. Enumerable.Range(0, 201).Select(_ => Guid.NewGuid())]
		);
		tooMany.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);

		using var atCeiling = await this._BulkAsync(
			token, tenantId, roleId,
			[.. Enumerable.Range(0, 200).Select(_ => Guid.NewGuid())]
		);
		atCeiling.StatusCode.Should().Be(HttpStatusCode.OK);
		(await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(atCeiling))
			.FailedCount.Should().Be(200);
	}

	[Fact]
	public async Task ItShouldTreatDuplicatesInTheBodyAsOneMember() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var accountId = await this._CreateTenantMemberAsync(tenantId);

		using var response = await this._BulkAsync(token, tenantId, roleId, accountId, accountId, accountId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(response);
		body.SucceededCount.Should().Be(1);
		body.FailedCount.Should().Be(0);
		(await this._CountAssignmentsAsync(accountId, roleId)).Should().Be(1);
		(await this._CountAuditLogsAsync(roleId, RoleAuditActions.Tenant.Role.User.Assigned)).Should().Be(1);
	}

	// ---------------------------------------------------------------------------------------
	// Guards: other organisation, dead entities (same answers as the single call)
	// ---------------------------------------------------------------------------------------

	[Theory]
	[InlineData(TenantRoleUserGuardCase.ForeignTenantRole)]
	[InlineData(TenantRoleUserGuardCase.StaffScopeRole)]
	[InlineData(TenantRoleUserGuardCase.DeletedRole)]
	public async Task ItShouldAnswerLikeTheSingleCallForARoleOfAnotherOrganisation(
		TenantRoleUserGuardCase guardCase
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var otherTenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.TechStartName);
		var roleId = guardCase switch {
			TenantRoleUserGuardCase.ForeignTenantRole => await this._CreateTenantRoleAsync(otherTenantId),
			TenantRoleUserGuardCase.StaffScopeRole => await this._CreateStaffRoleAsync(),
			TenantRoleUserGuardCase.DeletedRole => await this._CreateDeletedTenantRoleAsync(tenantId),
			TenantRoleUserGuardCase.ForeignTenantMember
				or TenantRoleUserGuardCase.StaffScopeAccount
				or TenantRoleUserGuardCase.DeletedMember
				or _ => throw new ArgumentOutOfRangeException(nameof(guardCase)),
		};
		var accountId = await this._CreateTenantMemberAsync(tenantId);

		using var single = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			BulkAssignTenantRoleUsersAsStaffSpec._GetSingleUrl(
				tenantId.ToString(), roleId.ToString(), accountId.ToString()
			),
			token
		);
		using var bulk = await this._BulkAsync(token, tenantId, roleId, accountId);

		bulk.StatusCode.Should().Be(HttpStatusCode.NotFound).And.Be(single.StatusCode);
		var singleProblem = await single.Content.ReadFromJsonAsync<AppProblemDetails>();
		var bulkProblem = await bulk.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(singleProblem);
		Assert.NotNull(bulkProblem);
		bulkProblem.TranslationKey.Should().Be(singleProblem.TranslationKey);
		bulkProblem.Title.Should().Be(singleProblem.Title);
		(await this._CountAssignmentsAsync(accountId, roleId)).Should().Be(0);
		(await this._CountAuditLogsAsync(roleId)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldRefuseAccountsOfAnotherOrganisationAsNotFoundAndAssignTheOthers() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var otherTenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.TechStartName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var own = await this._CreateTenantMemberAsync(tenantId);
		var foreign = await this._CreateTenantMemberAsync(otherTenantId);
		var staffAccount = await this._CreateStaffAccountAsync();
		var deleted = await this._CreateTenantMemberAsync(tenantId, isDeleted: true);
		var unknown = Guid.NewGuid();

		using var response = await this._BulkAsync(token, tenantId, roleId, own, foreign, staffAccount, deleted, unknown);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var raw = await response.Content.ReadAsStringAsync();
		var body = JsonSerializer.Deserialize<BulkResponse>(
			raw, BulkAssignTenantRoleUsersAsStaffSpec._Json
		);
		Assert.NotNull(body);
		body.SucceededCount.Should().Be(1);
		body.FailedCount.Should().Be(4);
		body.FailedItems.Select(item => item.Reason).Should().OnlyContain(reason => reason == "not_found");
		body.FailedItems.Select(item => item.UserAccountId)
			.Should().BeEquivalentTo([foreign, staffAccount, deleted, unknown]);
		// Foreign, staff and unknown accounts are indistinguishable: nothing but the id sent.
		raw.Should().NotContain(otherTenantId.ToString());

		(await this._CountAssignmentsAsync(own, roleId)).Should().Be(1);
		(await this._CountAssignmentsAsync(foreign, roleId)).Should().Be(0);
		(await this._CountAssignmentsAsync(staffAccount, roleId)).Should().Be(0);
		(await this._CountAssignmentsAsync(deleted, roleId)).Should().Be(0);
		(await this._CountAuditLogsAsync(roleId, RoleAuditActions.Tenant.Role.User.Assigned)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldAssignASuspendedMember() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var suspended = await this._CreateTenantMemberAsync(tenantId, status: AccountStatus.Suspended);

		using var response = await this._BulkAsync(token, tenantId, roleId, suspended);

		(await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(response)).SucceededCount.Should().Be(1);
		(await this._CountAssignmentsAsync(suspended, roleId)).Should().Be(1);
	}

	// ---------------------------------------------------------------------------------------
	// Partial success, audit, cap, concurrency
	// ---------------------------------------------------------------------------------------

	[Fact]
	public async Task ItShouldReportAlreadyAssignedMembersWithoutErrorOrAuditLine() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var already = await this._CreateTenantMemberAsync(tenantId);
		var fresh = await this._CreateTenantMemberAsync(tenantId);
		using var first = await this._BulkAsync(token, tenantId, roleId, already);
		first.EnsureSuccessStatusCode();

		using var response = await this._BulkAsync(token, tenantId, roleId, already, fresh);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(response);
		body.SucceededCount.Should().Be(1);
		body.FailedItems.Should().ContainSingle()
			.Which.Should().Match<BulkFailedItem>(item =>
				item.UserAccountId == already && item.Reason == "already_assigned");
		// One line each: the second request added none for the member who already had the role.
		(await this._CountAuditLogsAsync(roleId, RoleAuditActions.Tenant.Role.User.Assigned)).Should().Be(2);
	}

	[Fact]
	public async Task ItShouldWriteOneAuditLineInTheTransactionOfEachAddedMember() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var accounts = new List<Guid> {
			await this._CreateTenantMemberAsync(tenantId),
			await this._CreateTenantMemberAsync(tenantId),
			await this._CreateTenantMemberAsync(tenantId),
		};

		using var response = await this._BulkAsync(token, tenantId, roleId, [.. accounts]);
		response.EnsureSuccessStatusCode();

		await using var db = this._Fixture.OpenDb();
		var logs = await db.Context.AuditLog
			.Where(log => log.TargetId == roleId && log.Action == RoleAuditActions.Tenant.Role.User.Assigned)
			.ToListAsync();
		logs.Should().HaveCount(3);
		logs.Select(BulkAssignTenantRoleUsersAsStaffSpec._AccountIdOf)
			.Should().BeEquivalentTo(accounts);

		foreach (var accountId in accounts) {
			var junctionXmin = await db.Context.Database
				.SqlQuery<string>($"""
					SELECT xmin::text AS "Value" FROM user_account_roles
					WHERE user_account_id = {accountId} AND role_id = {roleId}
					""")
				.FirstAsync();
			var auditXmin = await db.Context.Database
				.SqlQuery<string>($"""
					SELECT xmin::text AS "Value" FROM audit_logs
					WHERE target_id = {roleId}
						AND action = {RoleAuditActions.Tenant.Role.User.Assigned}
						AND (details::jsonb)->>'UserAccountId' = {accountId.ToString()}
					""")
				.FirstAsync();
			auditXmin.Should().Be(junctionXmin);
		}
	}

	[Fact]
	public async Task ItShouldRefuseOnlyTheMembersAtTheMaximumNumberOfRoles() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var full = await this._CreateTenantMemberAsync(tenantId);
		var free = await this._CreateTenantMemberAsync(tenantId);
		for (var i = 0; i < AppEnvironment.Instance.MAX_ROLES_PER_USER; i++) {
			var filled = await this._CreateTenantRoleAsync(tenantId);
			using var fill = await this._BulkAsync(token, tenantId, filled, full);
			fill.EnsureSuccessStatusCode();
		}
		var roleId = await this._CreateTenantRoleAsync(tenantId);

		using var response = await this._BulkAsync(token, tenantId, roleId, full, free);

		var body = await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(response);
		body.SucceededCount.Should().Be(1);
		body.FailedItems.Should().ContainSingle()
			.Which.Should().Match<BulkFailedItem>(item =>
				item.UserAccountId == full && item.Reason == "max_roles_exceeded");
		(await this._CountAssignmentsAsync(full, roleId)).Should().Be(0);
		(await this._CountAssignmentsAsync(free, roleId)).Should().Be(1);
		(await this._CountLiveRolesForMemberAsync(full))
			.Should().Be(AppEnvironment.Instance.MAX_ROLES_PER_USER);
	}

	/// <summary>
	/// Two overlapping requests, the second with the ids reversed (the order that deadlocks
	/// naive batch locking): every member ends with one link and one audit line, no 500.
	/// </summary>
	[Fact]
	public async Task ItShouldHandleTwoRequestsAtTheSameTimeWithoutDuplicatesOrDeadlock() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await this._GetTenantIdAsync(SeedConstants.Tenants.AcmeName);
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		var accounts = new List<Guid>();
		for (var i = 0; i < 8; i++) {
			accounts.Add(await this._CreateTenantMemberAsync(tenantId));
		}

		var results = await Task.WhenAll(
			this._BulkAsync(token, tenantId, roleId, [.. accounts]),
			this._BulkAsync(token, tenantId, roleId, [.. accounts.AsEnumerable().Reverse()])
		);

		results.Should().OnlyContain(r => r.StatusCode == HttpStatusCode.OK);
		var bodies = new List<BulkResponse>();
		foreach (var result in results) {
			bodies.Add(await BulkAssignTenantRoleUsersAsStaffSpec._ReadAsync(result));
			result.Dispose();
		}
		bodies.Sum(b => b.SucceededCount).Should().Be(8);
		bodies.Sum(b => b.FailedCount).Should().Be(8);
		bodies.SelectMany(b => b.FailedItems).Should().OnlyContain(i => i.Reason == "already_assigned");
		foreach (var accountId in accounts) {
			(await this._CountAssignmentsAsync(accountId, roleId)).Should().Be(1);
		}
		(await this._CountAuditLogsAsync(roleId, RoleAuditActions.Tenant.Role.User.Assigned)).Should().Be(8);
	}

	// ---------------------------------------------------------------------------------------
	// Helpers
	// ---------------------------------------------------------------------------------------

	private static Guid _AccountIdOf(AuditLog log) {
		Assert.NotNull(log.Details);
		using var document = JsonDocument.Parse(log.Details);
		return document.RootElement.GetProperty("UserAccountId").GetGuid();
	}

	private async Task<string> _CreateStaffTokenWithPermissionsAsync(
		string emailPrefix,
		params string[] permissionKeys
	) {
		var email = $"{emailPrefix}-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email);

		await using var db = this._Fixture.OpenDb();
		var staffAccount = await (
			from account in db.Context.UserAccount
			where account.UserId == userId
				&& account.Scope == AccountScope.Staff
				&& !account.IsDeleted
			select account
		).FirstAsync();

		var role = Role.CreateStaffRole(
			$"{emailPrefix}-permission-{Guid.NewGuid():N}",
			"Test-only staff role for bulk tenant role assignment permissions"
		);
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();

		foreach (var permissionKey in permissionKeys) {
			_ = db.Context.RolePermission.Add(new RolePermission {
				RoleId = role.GetRequiredId(),
				PermissionKey = permissionKey,
			});
		}
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = staffAccount.GetRequiredId(),
			RoleId = role.GetRequiredId(),
		});
		_ = await db.Context.SaveChangesAsync();

		return await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
	}

	private async Task<Guid> _GetTenantIdAsync(string tenantName) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		return await TenantTestHelper.GetTenantIdByNameAsync(this._Http, token, tenantName);
	}

	private async Task<Guid> _GetTenantFullAccessRoleIdAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		return await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
	}

	private async Task<Guid> _CreateTenantRoleAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateTenantRole(
			tenantId,
			name: "Tenant Role " + Guid.NewGuid().ToString("N")[..8],
			description: "Role created for bulk assignment tests"
		);
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<Guid> _CreateDeletedTenantRoleAsync(Guid tenantId) {
		var roleId = await this._CreateTenantRoleAsync(tenantId);
		await using var db = this._Fixture.OpenDb();
		_ = await db.Context.Database.ExecuteSqlAsync(
			$"UPDATE roles SET is_deleted = TRUE, deleted_at = NOW(), updated_at = NOW() WHERE id = {roleId}"
		);
		return roleId;
	}

	private async Task<Guid> _CreateStaffRoleAsync() {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole(
			name: "Staff Role " + Guid.NewGuid().ToString("N")[..8],
			description: "Staff role created for bulk assignment tests"
		);
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<Guid> _CreateStaffAccountAsync() {
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"staff-account-{Guid.NewGuid():N}@example.com"
		);
		await using var db = this._Fixture.OpenDb();
		return await (
			from account in db.Context.UserAccount
			where account.UserId == userId && account.Scope == AccountScope.Staff && !account.IsDeleted
			select account.GetRequiredId()
		).FirstAsync();
	}

	private async Task<Guid> _CreateTenantMemberAsync(
		Guid tenantId,
		AccountStatus status = AccountStatus.Active,
		bool isDeleted = false
	) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"member-{Guid.NewGuid().ToString("N")[..8]}@example.com",
			Password = "hash",
			FirstName = "Bulk",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();

		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		account.Status = status;
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();

		if (isDeleted) {
			account.IsDeleted = true;
			account.DeletedAt = DateTime.UtcNow;
			_ = await db.Context.SaveChangesAsync();
		}

		return account.GetRequiredId();
	}

	private async Task<int> _CountAssignmentsAsync(Guid userAccountId, Guid roleId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.UserAccountRole
			.Where(uap => uap.UserAccountId == userAccountId && uap.RoleId == roleId)
			.CountAsync();
	}

	private async Task<int> _CountLiveRolesForMemberAsync(Guid userAccountId) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from uap in db.Context.UserAccountRole
			from p in db.Context.Role
			where p.Id == uap.RoleId && uap.UserAccountId == userAccountId && !p.IsDeleted
			select uap.RoleId
		).CountAsync();
	}

	private async Task<int> _CountAuditLogsAsync(Guid targetId, string? action = null) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.AuditLog
			.Where(log => log.TargetId == targetId && (action == null || log.Action == action))
			.CountAsync();
	}

	private sealed record BulkResponse {
		public int SucceededCount { get; init; }
		public int FailedCount { get; init; }
		public List<BulkFailedItem> FailedItems { get; init; } = [];
	}

	private sealed record BulkFailedItem {
		public Guid UserAccountId { get; init; }
		public string Reason { get; init; } = string.Empty;
	}
}
