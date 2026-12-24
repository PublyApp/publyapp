
using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

public sealed class GetScopeAuthDataSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public GetScopeAuthDataSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldReturnOkForActiveTenant() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ $"?scope={acmeId}";
		var result = await this._Http.GetOkAsync<TenantScopeAuthDataResponse>(url, acmeAdminToken);
		result.Id.Should().Be(acmeId);
		result.Code.Should().Be(
			SeedConstants.Tenants.AcmeCode
		);
		result.Name.Should().Be(
			SeedConstants.Tenants.AcmeName
		);
		result.IsAdmin.Should().BeTrue();
		// Full access is the wildcard alone, never "*" plus the other roles' keys.
		result.Permissions.Should().Equal(PermissionService.WildcardPermission);
	}

	[Fact]
	public async Task
	ItShouldReturnCanonicalTenantModulePermissionKeys() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var rolePermissions = new[] {
			new[] {
				AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key,
				AppPermissions.Tenant.Modules.ACCESS_BILLING.Key
			},
			[
				AppPermissions.Tenant.Modules.ACCESS_BILLING.Key,
				AppPermissions.Tenant.Modules.ACCESS_SETTINGS.Key
			]
		};
		var createdRoleIds = new List<Guid>();

		try {
			foreach (var permissions in rolePermissions) {
				createdRoleIds.Add(
					await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
						acmeId,
						permissions,
						"Tenant Auth Data Spec",
						"Created for tenant auth data permission assertions"
					)
				);
			}

			// The seeded Acme admin holds the full-access Owner role (wildcard), so the
			// exact role-derived set is proven on a member with no seeded roles.
			var memberEmail = await TenantMemberTestHelper.SeedMemberAsync(
				this._Fixture,
				acmeId,
				[],
				"auth-data",
				"AuthData",
				"Member"
			);

			await RoleTestHelper.AssignRoleToTenantUserAsync(
				this._Fixture,
				memberEmail,
				acmeId,
				createdRoleIds,
				"Expected tenant user account to exist for auth-data test",
				"Expected tenant user account id to exist for auth-data test"
			);

			var acmeMemberToken = await this._AuthClient.LoginAsync(
				memberEmail,
				TestConstants.SeedPassword
			);

			var url = $"{Routes.Auth.GetScopeAuthData}"
				+ $"?scope={acmeId}";
			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				url
			).WithSessionToken(acmeMemberToken);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should().Be(HttpStatusCode.OK);

			var result = await response.Content
				.ReadFromJsonAsync<TenantScopeAuthDataResponse>();
			result.Should().NotBeNull();

			var expectedPermissions = rolePermissions
				.SelectMany(permissions => permissions)
				.Distinct(StringComparer.OrdinalIgnoreCase)
				.ToList();

			Assert.NotNull(result);
			result.Permissions.Should().BeEquivalentTo(expectedPermissions);
			result.Permissions.Should().OnlyHaveUniqueItems();
			result.Permissions.Should().OnlyContain(permission =>
				permission.StartsWith(
					"tenant.modules.",
				StringComparison.Ordinal
				)
			);
			result.Permissions.Should().NotContain(permission =>
				permission.StartsWith(
					"can_access_",
					StringComparison.Ordinal
				)
			);
			result.Permissions.Should().NotContain(
				AppPermissions.Tenant.Modules.ACCESS_USERS.Key
			);
		} finally {
			await this._CleanupScopeAuthDataTestArtifactsAsync(createdRoleIds);
		}
	}

	[Fact]
	public async Task
	ItShouldNotListASoftDeletedPermissionHeldThroughARoleInTenantScopeAuthData() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var deletedKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Tenant,
			softDeleted: true
		);
		var liveKey = AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key;
		var roleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture,
			acmeId,
			[liveKey, deletedKey],
			"Tenant Auth Data Deleted Permission Spec"
		);

		try {
			var memberEmail = await TenantMemberTestHelper.SeedMemberAsync(
				this._Fixture,
				acmeId,
				[],
				"auth-data-deleted",
				"AuthData",
				"Member"
			);
			await RoleTestHelper.AssignRoleToTenantUserAsync(
				this._Fixture,
				memberEmail,
				acmeId,
				[roleId],
				"Expected tenant user account to exist for auth-data test"
			);
			var token = await this._AuthClient.LoginAsync(memberEmail, TestConstants.SeedPassword);

			var result = await this._Http.GetOkAsync<TenantScopeAuthDataResponse>(
				$"{Routes.Auth.GetScopeAuthData}?scope={acmeId}",
				token
			);

			result.Permissions.Should().ContainSingle().Which.Should().Be(liveKey);
			result.IsAdmin.Should().BeFalse();
		} finally {
			await RoleTestHelper.CleanupTenantRoleArtifactsAsync(this._Fixture, [roleId]);
		}
	}

	[Fact]
	public async Task
	ItShouldExcludeRevokedDeletedAndWrongScopePermissionsFromTenantScopeAuthData() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var createdRoleIds = new List<Guid>();

		try {
			var activeRoleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
				acmeId,
				[AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key],
				"Tenant Auth Data Spec",
				"Created for tenant auth data permission assertions"
			);
			var revokedPermissionRoleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
				acmeId,
				[AppPermissions.Tenant.Modules.ACCESS_USERS.Key],
				"Tenant Auth Data Spec",
				"Created for tenant auth data permission assertions"
			);
			var softDeletedLinkRoleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
				acmeId,
				[AppPermissions.Tenant.Modules.ACCESS_BILLING.Key],
				"Tenant Auth Data Spec",
				"Created for tenant auth data permission assertions"
			);
			var wrongScopeRoleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
				acmeId,
				[],
				"Tenant Auth Data Spec",
				"Created for tenant auth data permission assertions"
			);

			createdRoleIds.AddRange(
				[
					activeRoleId,
					revokedPermissionRoleId,
					softDeletedLinkRoleId,
					wrongScopeRoleId,
				]
			);

			// The seeded Acme admin holds the full-access Owner role (wildcard), so the
			// leak-proof set is proven on a member with no seeded roles.
			var memberEmail = await TenantMemberTestHelper.SeedMemberAsync(
				this._Fixture,
				acmeId,
				[],
				"auth-data",
				"AuthData",
				"Member"
			);

			await RoleTestHelper.AssignRoleToTenantUserAsync(
				this._Fixture,
				memberEmail,
				acmeId,
				createdRoleIds,
				"Expected tenant user account to exist for auth-data test",
				"Expected tenant user account id to exist for auth-data test"
			);

			await this._ConfigureTenantAuthPermissionLeakScenarioAsync(
				tenantId: acmeId,
				email: memberEmail,
				revokedPermissionRoleId: revokedPermissionRoleId,
				revokedPermissionKey: AppPermissions.Tenant.Modules.ACCESS_USERS.Key,
				softDeletedLinkRoleId: softDeletedLinkRoleId,
				wrongScopeRoleId: wrongScopeRoleId,
				wrongScopePermissionKey: AppPermissions.Staff.Users.LIST_FOR_STAFF.Key
			);

			var acmeMemberToken = await this._AuthClient.LoginAsync(
				memberEmail,
				TestConstants.SeedPassword
			);

			var url = $"{Routes.Auth.GetScopeAuthData}"
				+ $"?scope={acmeId}";
			var result = await this._Http.GetOkAsync<TenantScopeAuthDataResponse>(
				url,
				acmeMemberToken
			);
			result.Permissions.Should().BeEquivalentTo(
							[AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key]
						);
		} finally {
			await this._CleanupScopeAuthDataTestArtifactsAsync(createdRoleIds);
		}
	}

	[Fact]
	public async Task
	ItShouldReturnAllAssignedTenantRolesEvenWhenTheyExceedConfiguredCap() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var createdRoleIds = new List<Guid>();
		var requestedRoleCount = AppEnvironment.Instance.MAX_ROLES_PER_USER + 1;

		try {
			for (var index = 0; index < requestedRoleCount; index++) {
				createdRoleIds.Add(
					await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture,
						acmeId,
						[AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key],
						"Tenant Auth Data Spec",
						"Created for tenant auth data permission assertions"
					)
				);
			}

			// Auth data must expose the full effective role set even if historical data grows
			// past the configurable write-time cap. A member with no seeded roles keeps the
			// expected set exactly the created roles.
			var memberEmail = await TenantMemberTestHelper.SeedMemberAsync(
				this._Fixture,
				acmeId,
				[],
				"auth-data",
				"AuthData",
				"Member"
			);

			await RoleTestHelper.AssignRoleToTenantUserAsync(
				this._Fixture,
				memberEmail,
				acmeId,
				createdRoleIds,
				"Expected tenant user account to exist for auth-data test",
				"Expected tenant user account id to exist for auth-data test"
			);

			var acmeMemberToken = await this._AuthClient.LoginAsync(
				memberEmail,
				TestConstants.SeedPassword
			);

			var url = $"{Routes.Auth.GetScopeAuthData}"
				+ $"?scope={acmeId}";
			var result = await this._Http.GetOkAsync<TenantScopeAuthDataResponse>(
				url,
				acmeMemberToken
			);
			result.Roles.Should().HaveCount(requestedRoleCount);
			result.Roles.Select(role => role.Id)
				.Should()
				.BeEquivalentTo(createdRoleIds);
		} finally {
			await this._CleanupScopeAuthDataTestArtifactsAsync(createdRoleIds);
		}
	}

	[Fact]
	public async Task
	ItShouldReturnStaffDataForStaffScope() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ "?scope=staff";
		var result = await this._Http.GetOkAsync<StaffScopeAuthDataResponse>(url, staffToken);
		result.Code.Should().Be("staff");
		result.IsAdmin.Should().BeTrue();
		result.Permissions.Should().Equal(PermissionService.WildcardPermission);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenWhenNonStaffAccessesStaffScope() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ "?scope=staff";
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(acmeAdminToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		await response.ShouldBeProblemAsync("not-a-staff-user");
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForInvalidTenantGuid() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ "?scope=not-a-valid-guid";
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(acmeAdminToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		await response.ShouldBeProblemAsync("forbidden");
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenNoScopeIsGiven() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			Routes.Auth.GetScopeAuthData
		).WithSessionToken(acmeAdminToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be("query-parameters-missing");
		problem.Errors.Should().ContainKey("Scope");
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenWhenTheTenantMembershipIsSuspended() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		await TenantUserTestHelper.SetStatesAsync(
			this._Fixture,
			acmeId,
			TestConstants.AcmeAdminEmail,
			isMembershipSuspended: true,
			UserStatus.Active
		);

		try {
			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				$"{Routes.Auth.GetScopeAuthData}?scope={acmeId}"
			).WithSessionToken(acmeAdminToken);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.Forbidden);

			await response.ShouldBeProblemAsync("forbidden");
		} finally {
			await TenantUserTestHelper.SetStatesAsync(
				this._Fixture,
				acmeId,
				TestConstants.AcmeAdminEmail,
				isMembershipSuspended: false,
				UserStatus.Active
			);
		}
	}

	[Fact]
	public async Task
	ItShouldReturn403WithKeyForSuspendedTenant() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Suspend Acme
		using var suspend =
			await TenantTestHelper.SuspendTenantAsync(
				this._Http, staffToken, acmeId
			);
		suspend.StatusCode.Should().Be(HttpStatusCode.OK);

		try {
			var acmeAdminToken =
				await this._AuthClient.LoginAsAcmeAdminAsync();

			var url = $"{Routes.Auth.GetScopeAuthData}"
				+ $"?scope={acmeId}";
			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				url
			).WithSessionToken(acmeAdminToken);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.Forbidden);

			await response.ShouldBeProblemAsync("tenant-suspended");
		} finally {
			using var cleanup =
				await TenantTestHelper
					.ReactivateTenantAsync(
						this._Http, staffToken, acmeId
					);
		}
	}

	[Fact]
	public async Task
	ItShouldReturn403ForNonMember() {
		var (_, techStartId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.TechStartName
		);

		// Acme admin is NOT a member of TechStart
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ $"?scope={techStartId}";
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(acmeAdminToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		var problem = await response.Content
			.ReadFromJsonAsync<AppProblemDetails>();
		problem.Should().NotBeNull();
		// Non-member: generic forbidden, NOT
		// "tenant-suspended"
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be("forbidden");
	}

	[Fact]
	public async Task
	ItShouldReturnOkAfterReactivation() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Suspend then reactivate
		using var suspend =
			await TenantTestHelper.SuspendTenantAsync(
				this._Http, staffToken, acmeId
			);
		suspend.StatusCode.Should().Be(HttpStatusCode.OK);

		using var reactivate =
			await TenantTestHelper.ReactivateTenantAsync(
				this._Http, staffToken, acmeId
			);
		reactivate.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		// Now access should work again
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = $"{Routes.Auth.GetScopeAuthData}"
			+ $"?scope={acmeId}";
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(acmeAdminToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedForGloballySuspendedUser() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		await this._SetUserSuspendedByEmailAsync(
			TestConstants.AcmeAdminEmail,
			isSuspended: true
		);

		try {
			var url = $"{Routes.Auth.GetScopeAuthData}"
				+ $"?scope={acmeId}";
			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				url
			).WithSessionToken(acmeAdminToken);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.Unauthorized);
		} finally {
			await this._SetUserSuspendedByEmailAsync(
				TestConstants.AcmeAdminEmail,
				isSuspended: false
			);
		}
	}

	private async Task _SetUserSuspendedByEmailAsync(
		string email,
		bool isSuspended
	) {
		var trimmedEmail = email.Trim();

		await using var db = this._Fixture.OpenDb();

		var matchedUser = await (
			from u in db.Context.User
			where !u.IsDeleted
			select new UserEmailLookup(u.Id, u.Email)
		).ToListAsync();

		var user = matchedUser.FirstOrDefault(candidate =>
			string.Equals(
				candidate.Email,
				trimmedEmail,
				StringComparison.OrdinalIgnoreCase
			)
		);

		if (user is null) {
			throw new InvalidOperationException(
				"Expected user to exist for suspension test"
			);
		}

		var userId = user.Id;
		if (userId is null) {
			throw new InvalidOperationException(
				"Expected user id to exist for suspension test"
			);
		}

		var updatedCount = await db.Context.User
			.Where(u => u.Id == userId)
			.ExecuteUpdateAsync(setters => setters
				.SetProperty(
					u => u.Status,
					isSuspended
						? UserStatus.Suspended
						: UserStatus.Active
				)
				.SetProperty(u => u.UpdatedAt, DateTime.UtcNow));

		updatedCount.Should().Be(1);
	}
	private async Task _ConfigureTenantAuthPermissionLeakScenarioAsync(
		Guid tenantId,
		string email,
		Guid revokedPermissionRoleId,
		string revokedPermissionKey,
		Guid softDeletedLinkRoleId,
		Guid wrongScopeRoleId,
		string wrongScopePermissionKey
	) {
		var tenantUserAccountId = await RoleTestHelper.GetTenantUserAccountIdByEmailAsync(
			this._Fixture,
			tenantId,
			email,
			"Expected tenant user account to exist for auth-data test",
			"Expected tenant user account id to exist for auth-data test"
		);

		await using var db = this._Fixture.OpenDb();

		var revokedPermission = await (
			from pp in db.Context.RolePermission
			where pp.RoleId == revokedPermissionRoleId
				&& pp.PermissionKey == revokedPermissionKey
			select pp
		).FirstOrDefaultAsync();

		if (revokedPermission is null) {
			throw new InvalidOperationException(
				"Expected role permission to exist for auth-data test"
			);
		}

		// Revoked permission membership is represented by no RolePermission row.
		db.Context.RolePermission.Remove(revokedPermission);

		var softDeletedLink = await (
			from uap in db.Context.UserAccountRole
			where uap.RoleId == softDeletedLinkRoleId
				&& uap.UserAccountId == tenantUserAccountId
			select uap
		).FirstOrDefaultAsync();

		if (softDeletedLink is null) {
			throw new InvalidOperationException(
				"Expected user-account role link to exist for auth-data test"
			);
		}

		// Revoked role membership is represented by no UserAccountRole row.
		db.Context.UserAccountRole.Remove(softDeletedLink);

		_ = await db.Context.RolePermission.AddAsync(
			new RolePermission {
				RoleId = wrongScopeRoleId,
				PermissionKey = wrongScopePermissionKey
			}
		);

		await db.Context.SaveChangesAsync();
	}

	private async Task _CleanupScopeAuthDataTestArtifactsAsync(
		IReadOnlyCollection<Guid> roleIds
	) {
		if (roleIds.Count == 0) {
			return;
		}

		await using var db = this._Fixture.OpenDb();

		var roleIdList = roleIds.ToList();

		var linksToRemove = await (
			from uap in db.Context.UserAccountRole
			where roleIdList.Contains(uap.RoleId)
			select uap
		).ToListAsync();

		if (linksToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(linksToRemove);
		}

		var permissionsToRemove = await (
			from pp in db.Context.RolePermission
			where roleIdList.Contains(pp.RoleId)
			select pp
		).ToListAsync();

		if (permissionsToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(permissionsToRemove);
		}

		var rolesToRemove = (await (
			from p in db.Context.Role
			select p
		).ToListAsync())
			.Where(role => roleIdList.Contains(role.GetRequiredId()))
			.ToList();

		if (rolesToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(rolesToRemove);
			await db.Context.SaveChangesAsync();
		}
	}


	private sealed record UserEmailLookup(
		Guid? Id,
		string Email
	);

	private record TenantScopeAuthDataResponse {
		public Guid Id { get; init; }
		public string Name { get; init; } = string.Empty;
		public string Code { get; init; } = string.Empty;
		public List<AuthRoleResponse> Roles { get; init; } = [];
		public bool IsAdmin { get; init; }
		public List<string> Permissions { get; init; } = [];
	}

	private record StaffScopeAuthDataResponse {
		public string Code { get; init; } = string.Empty;
		public List<AuthRoleResponse> Roles { get; init; } = [];
		public bool IsAdmin { get; init; }
		public List<string> Permissions { get; init; } = [];
	}

	private record AuthRoleResponse {
		public Guid Id { get; init; }
		public string Name { get; init; } = string.Empty;
		public List<string> Permissions { get; init; } = [];
	}
}
