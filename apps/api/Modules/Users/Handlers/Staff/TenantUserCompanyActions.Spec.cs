
using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class TenantUserCompanyActionsSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantUserCompanyActionsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldAuditTheRevokeOfThePersonsOwnInvitationWhenLinkingThem() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var fullTenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, $"Link audit {Guid.NewGuid():N}", maxUsers: 1
		);
		var otherTenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, $"Link audit other {Guid.NewGuid():N}"
		);
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, otherTenantId, []);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, fullTenantId, email
		);
		await using var db = this._Fixture.OpenDb();
		var userId = (await db.Context.User.AsNoTracking().SingleAsync(u => u.Email == email)).GetRequiredId();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompaniesUrl(userId),
				staffToken,
				new { tenantIds = new[] { fullTenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await response.Content.ReadAsStringAsync()).Should().NotContain("evokedInvitation");
		(await db.Context.AuditLog.AsNoTracking().AnyAsync(log =>
			log.Action == InvitationAuditActions.Invitation.Revoked
			&& log.TargetId == invitationId
		)).Should().BeTrue();
	}

	[Fact]
	public async Task
	ItShouldAssignTenantUserToNewAndPreviouslyRemovedCompanies() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompaniesUrl(seeded.UserId),
				staffToken,
				new {
					tenantIds = new[] {
						seeded.NewTenantId,
						seeded.RemovedTenantId,
					},
				}
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		result.Should().NotBeNull();
		if (result is null) {
			throw new InvalidOperationException(
				"Tenant user company assign response was empty."
			);
		}
		result.SucceededCount.Should().Be(
			2,
			"failed items: {0}",
			string.Join(
				", ",
				result.FailedItems.Select(item =>
					$"{item.TenantId}:{item.Error}"
				)
			)
		);
		result.FailedCount.Should().Be(0);
		result.FailedItems.Should().BeEmpty();

		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.NewTenantId,
			AccountStatus.Active
		);
		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.RemovedTenantId,
			AccountStatus.Active
		);
		await this._AssertDefaultRoleAssignedAsync(
			seeded.UserId,
			seeded.NewTenantId
		);
		await this._AssertDefaultRoleAssignedAsync(
			seeded.UserId,
			seeded.RemovedTenantId
		);
		await this._AssertOnlyDefaultRoleAssignedAsync(
			seeded.UserId,
			seeded.RemovedTenantId
		);
	}

	[Fact]
	public async Task
	ItShouldBulkSuspendAndReactivateTenantUserCompanies() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();

		using var suspendResponse = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetBulkSuspendUrl(seeded.UserId),
				staffToken,
				new {
					tenantIds = new[] {
						seeded.PrimaryTenantId,
						seeded.SecondaryTenantId,
					},
				}
			)
		);

		suspendResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		var suspendResult = await suspendResponse.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		suspendResult.Should().NotBeNull();
		if (suspendResult is null) {
			throw new InvalidOperationException(
				"Tenant user company bulk suspend response was empty."
			);
		}
		suspendResult.SucceededCount.Should().Be(2);
		suspendResult.FailedCount.Should().Be(0);

		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.PrimaryTenantId,
			AccountStatus.Suspended
		);
		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.SecondaryTenantId,
			AccountStatus.Suspended
		);

		using var reactivateResponse = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetBulkReactivateUrl(seeded.UserId),
				staffToken,
				new {
					tenantIds = new[] {
						seeded.PrimaryTenantId,
						seeded.SecondaryTenantId,
					},
				}
			)
		);

		reactivateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		var reactivateResult = await reactivateResponse.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		reactivateResult.Should().NotBeNull();
		if (reactivateResult is null) {
			throw new InvalidOperationException(
				"Tenant user company bulk reactivate response was empty."
			);
		}
		reactivateResult.SucceededCount.Should().Be(2);
		reactivateResult.FailedCount.Should().Be(0);

		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.PrimaryTenantId,
			AccountStatus.Active
		);
		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.SecondaryTenantId,
			AccountStatus.Active
		);
	}

	[Fact]
	public async Task
	ItShouldBulkRemoveTenantUserCompaniesWithoutDeletingTenantUserIdentity() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();
		var startedAt = DateTime.UtcNow;

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetBulkRemoveUrl(seeded.UserId),
				staffToken,
				new {
					tenantIds = new[] {
						seeded.PrimaryTenantId,
						seeded.SecondaryTenantId,
					},
				}
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		result.Should().NotBeNull();
		if (result is null) {
			throw new InvalidOperationException(
				"Tenant user company bulk remove response was empty."
			);
		}
		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(0);

		await this._AssertTenantMembershipRemovedAsync(
			seeded.UserId,
			seeded.PrimaryTenantId
		);
		await this._AssertTenantMembershipRemovedAsync(
			seeded.UserId,
			seeded.SecondaryTenantId
		);

		using var detailsResponse = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateRequest(
				HttpMethod.Get,
				TenantUserCompanyActionsSpec._GetTenantUserUrl(seeded.UserId),
				staffToken
			)
		);
		detailsResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		await this._AssertBulkRemoveAuditAsync(
			seeded.UserId,
			startedAt,
			[seeded.PrimaryTenantId, seeded.SecondaryTenantId]
		);
	}

	[Theory]
	[InlineData("""{}""")]
	[InlineData("""{ "tenantIds": [] }""")]
	[InlineData("""{ "tenantIds": ["not-a-guid"] }""")]
	public async Task
	ItShouldReturnValidationProblemForInvalidBulkTenantIds(
		string body
	) {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateRawJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetBulkRemoveUrl(seeded.UserId),
				staffToken,
				body
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldReturnValidationProblemWhenBulkCompanyRequestExceedsMaximum() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();
		var tenantIds = Enumerable
			.Range(0, 101)
			.Select(_ => $"\"{Guid.NewGuid()}\"");
		var body = $$"""
			{
				"tenantIds": [{{string.Join(",", tenantIds)}}]
			}
			""";

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateRawJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetBulkSuspendUrl(seeded.UserId),
				staffToken,
				body
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Theory]
	[InlineData("assign")]
	[InlineData("bulk-remove")]
	[InlineData("bulk-suspend")]
	[InlineData("bulk-reactivate")]
	public async Task
	ItShouldReturnBadRequestWhenCompanyActionUserIdIsMalformed(string action) {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompanyActionUrl(action, "not-a-guid"),
				staffToken,
				TenantUserCompanyActionsSpec._CreateValidCompanyActionBody(Guid.NewGuid())
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Theory]
	[InlineData("assign")]
	[InlineData("bulk-remove")]
	[InlineData("bulk-suspend")]
	[InlineData("bulk-reactivate")]
	public async Task
	ItShouldReturnNotFoundWhenCompanyActionTenantUserDoesNotExist(
		string action
	) {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompanyActionUrl(action, Guid.NewGuid().ToString()),
				staffToken,
				TenantUserCompanyActionsSpec._CreateValidCompanyActionBody(Guid.NewGuid())
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task
	ItShouldReturnPartialFailuresWhenAssigningExistingAndMissingCompanies() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();
		var missingTenantId = Guid.NewGuid();

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompaniesUrl(seeded.UserId),
				staffToken,
				new {
					tenantIds = new[] {
						seeded.PrimaryTenantId,
						seeded.NewTenantId,
						missingTenantId,
					},
				}
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		result.Should().NotBeNull();
		if (result is null) {
			throw new InvalidOperationException(
				"Tenant user company assign response was empty."
			);
		}
		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().Contain(item =>
			item.TenantId == seeded.PrimaryTenantId
			&& item.Error == "Already assigned"
		);
		result.FailedItems.Should().Contain(item =>
			item.TenantId == missingTenantId
			&& item.Error == "Tenant not found"
			&& item.TranslationKey == ResponseKeys.TenantNotFound.Value
		);

		await this._AssertTenantMembershipAsync(
			seeded.UserId,
			seeded.NewTenantId,
			AccountStatus.Active
		);
	}

	[Fact]
	public async Task ItShouldRefuseEveryCompanyWithAKeyWhenThePersonHasAStaffAccount() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await this._SeedTenantUserCompanyScenarioAsync();
		await using (var db = this._Fixture.OpenDb()) {
			await db.Context.UserAccount.AddAsync(
				UserAccount.CreateStaffAccount(seeded.UserId)
			);
			await db.Context.SaveChangesAsync();
		}

		using var response = await this._Http.SendAsync(
			TenantUserCompanyActionsSpec._CreateJsonRequest(
				HttpMethod.Post,
				TenantUserCompanyActionsSpec._GetCompaniesUrl(seeded.UserId),
				staffToken,
				new { tenantIds = new[] { seeded.NewTenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<TenantUserCompanyBulkActionResponse>();
		if (result is null) {
			throw new InvalidOperationException(
				"Tenant user company assign response was empty."
			);
		}
		var failed = result.FailedItems.Should().ContainSingle().Subject;
		failed.TenantId.Should().Be(seeded.NewTenantId);
		failed.Error.Should().Be("User has a staff account");
		failed.TranslationKey.Should().Be(ResponseKeys.UserHasStaffAccount.Value);
	}

	private async Task<SeededTenantUserCompanyScenario>
	_SeedTenantUserCompanyScenarioAsync() {
		await using var db = this._Fixture.OpenDb();

		var unique = Guid.NewGuid().ToString("N");
		var user = new User {
			Email = $"tenant-user-company-actions-{unique}@example.com",
			Password = "unused",
			FirstName = "Tenant",
			LastName = "Company Actions",
			Status = UserStatus.Active,
			IsVerified = true,
		};

		var primaryTenant = TenantUserCompanyActionsSpec._CreateTenant($"Actions Primary {unique}");
		var secondaryTenant = TenantUserCompanyActionsSpec._CreateTenant($"Actions Secondary {unique}");
		var newTenant = TenantUserCompanyActionsSpec._CreateTenant($"Actions New {unique}");
		var removedTenant = TenantUserCompanyActionsSpec._CreateTenant($"Actions Removed {unique}");

		await db.Context.User.AddAsync(user);
		await db.Context.Tenant.AddRangeAsync(
			primaryTenant,
			secondaryTenant,
			newTenant,
			removedTenant
		);
		await db.Context.SaveChangesAsync();

		var userId = user.GetRequiredId();
		var primaryTenantId = primaryTenant.GetRequiredId();
		var secondaryTenantId = secondaryTenant.GetRequiredId();
		var removedTenantId = removedTenant.GetRequiredId();

		var accounts = new[] {
			UserAccount.CreateTenantAccount(userId, primaryTenantId),
			UserAccount.CreateTenantAccount(userId, secondaryTenantId),
			UserAccount.CreateTenantAccount(userId, removedTenantId),
		};

		await db.Context.UserAccount.AddRangeAsync(accounts);
		await db.Context.SaveChangesAsync();

		// The removed membership used to be an admin: it held the tenant full-access role.
		await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(
			db.Context,
			removedTenantId,
			accounts[^1].GetRequiredId()
		);

		var staleRole = Role.CreateTenantRole(
			removedTenantId,
			$"Actions Stale Role {unique}"
		);
		await db.Context.Role.AddAsync(staleRole);
		await db.Context.SaveChangesAsync();
		// Reassignment must not resurrect this stale link; the service should
		// purge old membership role links before assigning the default role.
		await db.Context.UserAccountRole.AddAsync(
			new UserAccountRole {
				UserAccountId = accounts[^1].GetRequiredId(),
				RoleId = staleRole.GetRequiredId(),
			}
		);

		accounts[^1].Status = AccountStatus.Suspended;
		accounts[^1].IsDeleted = true;
		accounts[^1].DeletedAt = DateTime.UtcNow;
		await db.Context.SaveChangesAsync();

		return new SeededTenantUserCompanyScenario(
			UserId: userId,
			PrimaryTenantId: primaryTenantId,
			SecondaryTenantId: secondaryTenantId,
			NewTenantId: newTenant.GetRequiredId(),
			RemovedTenantId: removedTenantId
		);
	}

	private static Tenants.Entities.Tenant _CreateTenant(string name) {
		return new Tenants.Entities.Tenant {
			Name = name,
			Code = Guid.NewGuid().ToString("N")[..12],
			Status = TenantStatus.Active,
			MaxUsers = 100,
		};
	}

	private async Task _AssertTenantMembershipAsync(
		Guid userId,
		Guid tenantId,
		AccountStatus expectedStatus
	) {
		await using var db = this._Fixture.OpenDb();

		var account = await TenantUserCompanyActionsSpec._FindTenantMembershipAsync(
			db.Context,
			userId,
			tenantId
		);

		account.Should().NotBeNull();
		if (account is null) {
			throw new InvalidOperationException(
				"Expected tenant membership was not found."
			);
		}
		account.IsDeleted.Should().BeFalse();
		account.DeletedAt.Should().BeNull();
		account.Status.Should().Be(expectedStatus);
	}

	private async Task _AssertTenantMembershipRemovedAsync(
		Guid userId,
		Guid tenantId
	) {
		await using var db = this._Fixture.OpenDb();

		var account = await TenantUserCompanyActionsSpec._FindTenantMembershipAsync(
			db.Context,
			userId,
			tenantId
		);

		account.Should().NotBeNull();
		if (account is null) {
			throw new InvalidOperationException(
				"Expected removed tenant membership was not found."
			);
		}
		account.IsDeleted.Should().BeTrue();
		account.DeletedAt.Should().NotBeNull();
	}

	private async Task _AssertDefaultRoleAssignedAsync(
		Guid userId,
		Guid tenantId
	) {
		await using var db = this._Fixture.OpenDb();

		var query =
			from account in db.Context.UserAccount.IgnoreQueryFilters()
			join link in db.Context.UserAccountRole
				on account.Id equals link.UserAccountId
			join role in db.Context.Role.IgnoreQueryFilters()
				on link.RoleId equals role.Id
			where account.UserId == userId
				&& account.TenantId == tenantId
				&& account.Scope == AccountScope.Tenant
				&& !account.IsDeleted
				&& role.Scope == RoleScope.Tenant
				&& role.TenantId == tenantId
				&& role.IsDefault
				&& !role.IsDeleted
			select link;

		var hasDefaultRole = await query.AnyAsync();
		hasDefaultRole.Should().BeTrue();
	}

	private async Task _AssertOnlyDefaultRoleAssignedAsync(
		Guid userId,
		Guid tenantId
	) {
		await using var db = this._Fixture.OpenDb();

		var roles = await (
			from account in db.Context.UserAccount.IgnoreQueryFilters()
			join link in db.Context.UserAccountRole
				on account.Id equals link.UserAccountId
			join role in db.Context.Role.IgnoreQueryFilters()
				on link.RoleId equals role.Id
			where account.UserId == userId
				&& account.TenantId == tenantId
				&& account.Scope == AccountScope.Tenant
				&& !account.IsDeleted
				&& role.Scope == RoleScope.Tenant
				&& role.TenantId == tenantId
				&& !role.IsDeleted
			select role
		).ToListAsync();

		roles.Should().ContainSingle();
		roles[0].IsDefault.Should().BeTrue();
	}

	// The shared single-audit writer writes one row targeted at the tenant user, with
	// the requested and result accounting in its details payload.
	private async Task _AssertBulkRemoveAuditAsync(
		Guid tenantUserId,
		DateTime startedAt,
		IReadOnlyCollection<Guid> expectedTenantIds
	) {
		await using var db = this._Fixture.OpenDb();

		var staffUserId = await StaffUserTestHelper.GetUserIdByEmailAsync(
			db.Context,
			TestConstants.StaffAdminEmail
		);
		var auditLog = await AuditLogTestHelper.GetLatestForActionAsync(
			db.Context,
			UserAuditActions.Tenant.User.Companies.Bulk.Removed,
			startedAt,
			staffUserId
		);

		auditLog.TargetId.Should().Be(tenantUserId);
		auditLog.Details.Should().NotBeNull();
		Assert.NotNull(auditLog.Details);
		using var document = JsonDocument.Parse(auditLog.Details);
		var details = document.RootElement;

		details.GetProperty("TenantUserId").GetGuid().Should().Be(tenantUserId);
		details.GetProperty("RequestedCount").GetInt32()
			.Should()
			.Be(expectedTenantIds.Count);
		details.GetProperty("SucceededCount").GetInt32()
			.Should()
			.Be(expectedTenantIds.Count);
		details.GetProperty("FailedCount").GetInt32().Should().Be(0);
		details.GetProperty("RequestedTenantIds").EnumerateArray()
			.Select(item => item.GetGuid())
			.Should()
			.Equal(expectedTenantIds);
		details.GetProperty("FailedItems").GetArrayLength().Should().Be(0);
		details.GetProperty("PerformedByUserId").GetGuid().Should().Be(staffUserId);
	}

	private static async Task<UserAccount?> _FindTenantMembershipAsync(
		AppDbContext dbContext,
		Guid userId,
		Guid tenantId
	) {
		var query =
			from account in dbContext.UserAccount.IgnoreQueryFilters()
			where account.UserId == userId
				&& account.TenantId == tenantId
				&& account.Scope == AccountScope.Tenant
			select account;

		return await query.FirstOrDefaultAsync();
	}

	private static HttpRequestMessage _CreateJsonRequest(
		HttpMethod method,
		string url,
		string sessionToken,
		object body
	) {
		var request = TenantUserCompanyActionsSpec._CreateRequest(method, url, sessionToken);
		request.Content = JsonContent.Create(body);

		return request;
	}

	private static HttpRequestMessage _CreateRawJsonRequest(
		HttpMethod method,
		string url,
		string sessionToken,
		string body
	) {
		var request = TenantUserCompanyActionsSpec._CreateRequest(method, url, sessionToken);
		request.Content = new StringContent(
			body,
			System.Text.Encoding.UTF8,
			"application/json"
		);

		return request;
	}

	private static HttpRequestMessage _CreateRequest(
		HttpMethod method,
		string url,
		string sessionToken
	) {
		return new HttpRequestMessage(
			method,
			url
		).WithSessionToken(sessionToken);
	}

	private static string _GetTenantUserUrl(Guid userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			$"/tenant-users/{userId}"
		);
	}

	private static string _GetCompaniesUrl(Guid userId) {
		return TenantUserCompanyActionsSpec._GetCompaniesUrl(userId.ToString());
	}

	private static string _GetCompaniesUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			$"/tenant-users/{userId}/companies"
		);
	}

	private static string _GetBulkSuspendUrl(Guid userId) {
		return TenantUserCompanyActionsSpec._GetBulkSuspendUrl(userId.ToString());
	}

	private static string _GetBulkSuspendUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			$"/tenant-users/{userId}/companies/bulk-suspend"
		);
	}

	private static string _GetBulkReactivateUrl(Guid userId) {
		return TenantUserCompanyActionsSpec._GetBulkReactivateUrl(userId.ToString());
	}

	private static string _GetBulkReactivateUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			$"/tenant-users/{userId}/companies/bulk-reactivate"
		);
	}

	private static string _GetBulkRemoveUrl(Guid userId) {
		return TenantUserCompanyActionsSpec._GetBulkRemoveUrl(userId.ToString());
	}

	private static string _GetBulkRemoveUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			$"/tenant-users/{userId}/companies/bulk-remove"
		);
	}

	private static string _GetCompanyActionUrl(
		string action,
		string userId
	) {
		if (action == "assign") {
			return TenantUserCompanyActionsSpec._GetCompaniesUrl(userId);
		}
		if (action == "bulk-remove") {
			return TenantUserCompanyActionsSpec._GetBulkRemoveUrl(userId);
		}
		if (action == "bulk-suspend") {
			return TenantUserCompanyActionsSpec._GetBulkSuspendUrl(userId);
		}
		if (action == "bulk-reactivate") {
			return TenantUserCompanyActionsSpec._GetBulkReactivateUrl(userId);
		}

		throw new InvalidOperationException(
			$"Unsupported company action '{action}'."
		);
	}

	private static object _CreateValidCompanyActionBody(Guid tenantId) {
		return new { tenantIds = new[] { tenantId } };
	}

	private sealed record SeededTenantUserCompanyScenario(
		Guid UserId,
		Guid PrimaryTenantId,
		Guid SecondaryTenantId,
		Guid NewTenantId,
		Guid RemovedTenantId
	);

	private sealed record TenantUserCompanyBulkActionResponse {
		public int SucceededCount { get; init; }
		public int FailedCount { get; init; }
		public List<TenantUserCompanyFailedItemResponse> FailedItems { get; init; } = [];
	}

	private sealed record TenantUserCompanyFailedItemResponse {
		public Guid TenantId { get; init; }
		public string Error { get; init; } = string.Empty;
		public string? TranslationKey { get; init; }
	}
}
