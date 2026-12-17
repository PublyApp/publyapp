using FluentAssertions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Projects.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Services;

// A permission removed from the catalogue is only soft-deleted: its role_permissions rows
// stay. The effective set the authorization filters read must not grant it, on every path.
public sealed class PermissionServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public PermissionServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldNotGrantASoftDeletedStaffPermissionHeldThroughARole() {
		var deletedKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Staff,
			softDeleted: true
		);
		var liveKey = AppPermissions.Staff.Users.LIST_FOR_STAFF.Key;
		await using var db = this._Fixture.OpenDb();
		var userId = await PermissionServiceSpec._SeedUserAsync(db.Context);
		var account = UserAccount.CreateStaffAccount(userId);
		var role = Role.CreateStaffRole($"permdel-staff-{Guid.NewGuid():N}");

		await PermissionServiceSpec._GrantAsync(db.Context, account, role, [liveKey, deletedKey]);

		var granted = await new PermissionService(db.Context).GetPermissionsAsync(userId);

		granted.Should().ContainSingle().Which.Should().Be(liveKey);
	}

	[Fact]
	public async Task ItShouldNotGrantASoftDeletedTenantPermissionHeldThroughARole() {
		var deletedKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Tenant,
			softDeleted: true
		);
		var liveKey = AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key;
		await using var db = this._Fixture.OpenDb();
		var tenantId = await PermissionServiceSpec._SeedTenantAsync(db.Context);
		var userId = await PermissionServiceSpec._SeedUserAsync(db.Context);
		var account = UserAccount.CreateTenantAccount(userId, tenantId);
		var role = Role.CreateTenantRole(tenantId, $"permdel-tenant-{Guid.NewGuid():N}");

		await PermissionServiceSpec._GrantAsync(db.Context, account, role, [liveKey, deletedKey]);

		var granted = await new PermissionService(db.Context).GetTenantPermissionsAsync(userId, tenantId);

		granted.Should().ContainSingle().Which.Should().Be(liveKey);
	}

	[Fact]
	public async Task ItShouldNotGrantASoftDeletedProjectPermissionHeldThroughARole() {
		var deletedKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Project,
			softDeleted: true
		);
		var liveKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Project,
			softDeleted: false
		);
		await using var db = this._Fixture.OpenDb();
		var tenantId = await PermissionServiceSpec._SeedTenantAsync(db.Context);
		var project = new Project { TenantId = tenantId, Name = $"permdel-{Guid.NewGuid():N}" };
		_ = await db.Context.Project.AddAsync(project);
		await db.Context.SaveChangesAsync();
		var userId = await PermissionServiceSpec._SeedUserAsync(db.Context);
		var account = UserAccount.CreateProjectAccount(userId, tenantId, project.GetRequiredId());
		var role = Role.CreateProjectRole(tenantId, project.GetRequiredId(), $"permdel-project-{Guid.NewGuid():N}");

		await PermissionServiceSpec._GrantAsync(db.Context, account, role, [liveKey, deletedKey]);

		var granted = await new PermissionService(db.Context)
			.GetProjectPermissionsAsync(userId, tenantId, project.GetRequiredId());

		granted.Should().ContainSingle().Which.Should().Be(liveKey);
	}

	[Fact]
	public async Task ItShouldNotGrantASoftDeletedPermissionThroughRoleIds() {
		var deletedKey = await RoleTestHelper.CreateThrowawayPermissionAsync(
			this._Fixture,
			PermissionScope.Staff,
			softDeleted: true
		);
		var liveKey = AppPermissions.Staff.Users.LIST_FOR_STAFF.Key;
		await using var db = this._Fixture.OpenDb();
		var userId = await PermissionServiceSpec._SeedUserAsync(db.Context);
		var account = UserAccount.CreateStaffAccount(userId);
		var role = Role.CreateStaffRole($"permdel-ids-{Guid.NewGuid():N}");

		await PermissionServiceSpec._GrantAsync(db.Context, account, role, [liveKey, deletedKey]);

		var granted = await new PermissionService(db.Context)
			.GetPermissionsForRolesAsync([role.GetRequiredId()]);

		granted.Should().ContainSingle().Which.Should().Be(liveKey);
	}

	[Fact]
	public async Task ItShouldNotGrantANonStaffPermissionHeldByAStaffRole() {
		var tenantKey = AppPermissions.Tenant.Modules.ACCESS_DASHBOARD.Key;
		var liveKey = AppPermissions.Staff.Users.LIST_FOR_STAFF.Key;
		await using var db = this._Fixture.OpenDb();
		var userId = await PermissionServiceSpec._SeedUserAsync(db.Context);
		var account = UserAccount.CreateStaffAccount(userId);
		var role = Role.CreateStaffRole($"permdel-scope-{Guid.NewGuid():N}");

		await PermissionServiceSpec._GrantAsync(db.Context, account, role, [liveKey, tenantKey]);

		var granted = await new PermissionService(db.Context).GetPermissionsAsync(userId);

		granted.Should().ContainSingle().Which.Should().Be(liveKey);
	}

	private static async Task<Guid> _SeedTenantAsync(AppDbContext context) {
		var tenant = new Tenant {
			Name = $"permdel-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 20,
		};
		_ = await context.Tenant.AddAsync(tenant);
		await context.SaveChangesAsync();
		return tenant.GetRequiredId();
	}

	private static async Task<Guid> _SeedUserAsync(AppDbContext context) {
		var user = new User {
			Email = $"permdel-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = await context.User.AddAsync(user);
		await context.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private static async Task _GrantAsync(
		AppDbContext context,
		UserAccount account,
		Role role,
		string[] permissionKeys
	) {
		_ = await context.UserAccount.AddAsync(account);
		_ = await context.Role.AddAsync(role);
		await context.SaveChangesAsync();

		_ = await context.UserAccountRole.AddAsync(new UserAccountRole {
			UserAccountId = account.GetRequiredId(),
			RoleId = role.GetRequiredId(),
		});
		foreach (var key in permissionKeys) {
			_ = await context.RolePermission.AddAsync(new RolePermission {
				RoleId = role.GetRequiredId(),
				PermissionKey = key,
			});
		}

		await context.SaveChangesAsync();
	}
}
