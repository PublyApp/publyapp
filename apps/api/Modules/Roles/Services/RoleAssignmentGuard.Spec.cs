using FluentAssertions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// <see cref="RoleAssignmentGuard"/> answers for the scope the actor acts in: staff, or one
/// tenant. In a tenant only full access held IN that tenant lets the actor hand out the
/// full-access role; staff full access and full access in another tenant do not count.
/// </summary>
public sealed class RoleAssignmentGuardSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public RoleAssignmentGuardSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	public static TheoryData<string, bool, bool, bool, bool> TenantScopeCases() {
		// name, fullAccessInTenant, memberOfTenant, fullAccessInOtherTenant, staffFullAccess
		return new TheoryData<string, bool, bool, bool, bool> {
			{ "full access in the tenant", true, true, false, false },
			{ "member without full access", false, true, false, false },
			{ "full access in another tenant only", false, true, true, false },
			{ "staff full access only", false, false, false, true },
			{ "no membership at all", false, false, false, false },
		};
	}

	[Theory]
	[MemberData(nameof(RoleAssignmentGuardSpec.TenantScopeCases))]
	public async Task ItShouldGrantTheTenantFullAccessRoleOnlyToAFullAccessMemberOfThatTenant(
		string name,
		bool fullAccessInTenant,
		bool memberOfTenant,
		bool fullAccessInOtherTenant,
		bool staffFullAccess
	) {
		await using var db = this._Fixture.OpenDb();
		var tenant = await RoleAssignmentGuardSpec._CreateTenantAsync(db.Context);
		var other = await RoleAssignmentGuardSpec._CreateTenantAsync(db.Context);
		var userId = await RoleAssignmentGuardSpec._CreateUserAsync(db.Context);
		var tenantRoleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(
			db.Context, tenant
		);

		if (memberOfTenant) {
			var account = await RoleAssignmentGuardSpec._AddAccountAsync(
				db.Context, UserAccount.CreateTenantAccount(userId, tenant)
			);
			if (fullAccessInTenant) {
				await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(db.Context, tenant, account);
			}
		}
		if (fullAccessInOtherTenant) {
			var account = await RoleAssignmentGuardSpec._AddAccountAsync(
				db.Context, UserAccount.CreateTenantAccount(userId, other)
			);
			await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(db.Context, other, account);
		}
		if (staffFullAccess) {
			await RoleAssignmentGuardSpec._MakeStaffFullAccessAsync(db.Context, userId);
		}

		var guard = new RoleAssignmentGuard(db.Context);
		var actor = RoleAssignmentActor.InTenant(userId, tenant);

		var expected = fullAccessInTenant && memberOfTenant;
		(await guard.CanAssignRolesAsync(actor, [tenantRoleId])).Should().Be(expected, name);
		(await guard.ActorHasFullAccessAsync(actor)).Should().Be(expected, name);
	}

	[Fact]
	public async Task ItShouldLetATenantMemberHandOutARoleThatIsNotFullAccess() {
		await using var db = this._Fixture.OpenDb();
		var tenant = await RoleAssignmentGuardSpec._CreateTenantAsync(db.Context);
		var userId = await RoleAssignmentGuardSpec._CreateUserAsync(db.Context);
		_ = await RoleAssignmentGuardSpec._AddAccountAsync(db.Context, UserAccount.CreateTenantAccount(userId, tenant));
		var plain = Role.CreateTenantRole(tenant, $"plain-{Guid.NewGuid():N}", "Plain role", isFullAccess: false);
		_ = db.Context.Role.Add(plain);
		_ = await db.Context.SaveChangesAsync();

		var guard = new RoleAssignmentGuard(db.Context);

		(await guard.CanAssignRolesAsync(
			RoleAssignmentActor.InTenant(userId, tenant), [plain.GetRequiredId()]
		)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldKeepTheStaffScopeAnsweringForStaffFullAccessOnly() {
		await using var db = this._Fixture.OpenDb();
		var tenant = await RoleAssignmentGuardSpec._CreateTenantAsync(db.Context);
		var staffUser = await RoleAssignmentGuardSpec._CreateUserAsync(db.Context);
		await RoleAssignmentGuardSpec._MakeStaffFullAccessAsync(db.Context, staffUser);
		var tenantOnlyUser = await RoleAssignmentGuardSpec._CreateUserAsync(db.Context);
		var account = await RoleAssignmentGuardSpec._AddAccountAsync(
			db.Context, UserAccount.CreateTenantAccount(tenantOnlyUser, tenant)
		);
		await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(db.Context, tenant, account);
		var staffRoleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context);

		var guard = new RoleAssignmentGuard(db.Context);

		var staff = RoleAssignmentActor.Staff(staffUser);
		var tenantOnly = RoleAssignmentActor.Staff(tenantOnlyUser);
		(await guard.CanAssignRolesAsync(staff, [staffRoleId])).Should().BeTrue();
		(await guard.CanAssignRolesAsync(tenantOnly, [staffRoleId])).Should().BeFalse();
		(await guard.ActorHasFullAccessAsync(staff)).Should().BeTrue();
		(await guard.ActorHasFullAccessAsync(tenantOnly)).Should().BeFalse();
	}

	[Fact]
	public void ItShouldRefuseToBuildAnActorFromAnEmptyId() {
		var staffAct = () => RoleAssignmentActor.Staff(Guid.Empty);
		var emptyUser = () => RoleAssignmentActor.InTenant(Guid.Empty, Guid.NewGuid());
		var emptyTenant = () => RoleAssignmentActor.InTenant(Guid.NewGuid(), Guid.Empty);

		_ = staffAct.Should().Throw<ArgumentException>();
		_ = emptyUser.Should().Throw<ArgumentException>();
		_ = emptyTenant.Should().Throw<ArgumentException>();
	}

	private static async Task<Guid> _CreateTenantAsync(AppDbContext db) {
		var tenant = new Tenant {
			Name = $"Guard {Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..12],
			Status = TenantStatus.Active,
			MaxUsers = 100,
		};
		_ = db.Tenant.Add(tenant);
		_ = await db.SaveChangesAsync();
		return tenant.GetRequiredId();
	}

	private static async Task<Guid> _CreateUserAsync(AppDbContext db) {
		var user = new User {
			Email = $"guard-{Guid.NewGuid():N}@example.com",
			Password = "x",
			FirstName = "Guard",
			LastName = "Actor",
			IsVerified = true,
			Status = UserStatus.Active,
		};
		_ = db.User.Add(user);
		_ = await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private static async Task<Guid> _AddAccountAsync(
		AppDbContext db,
		UserAccount account
	) {
		account.ValidateAccountType();
		_ = db.UserAccount.Add(account);
		_ = await db.SaveChangesAsync();
		return account.GetRequiredId();
	}

	private static async Task _MakeStaffFullAccessAsync(
		AppDbContext db,
		Guid userId
	) {
		var account = await RoleAssignmentGuardSpec._AddAccountAsync(db, UserAccount.CreateStaffAccount(userId));
		var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db);
		await FullAccessRoleTestHelper.AssignAsync(db, account, roleId);
	}
}
