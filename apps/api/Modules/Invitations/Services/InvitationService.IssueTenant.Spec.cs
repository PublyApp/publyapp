using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Services;

// The one issuance entry for tenant invitations: one spec per outcome of the closed
// IssueTenantInvitationResult union, run against real Postgres through the service.
public sealed class InvitationServiceIssueTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public InvitationServiceIssueTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldIssueInvitationWithItsRolesWhenEverythingIsValid() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue ok");
		var roleId = await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(db, tenantId);
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[roleId],
			RoleAssignmentActor.Staff(inviterId)
		);

		var success = result.Should().BeOfType<IssueTenantInvitationResult.Success>().Subject;
		success.Invitation.TenantId.Should().Be(tenantId);
		success.Token.Should().NotBeNullOrEmpty();
		success.Invitation.RoleIds.Should().Equal(roleId);
	}

	[Fact]
	public async Task ItShouldRefuseInvalidRolesWhenRolesBelongToAnotherTenant() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue roles");
		var otherTenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue other");
		var foreignRoleId = await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(db, otherTenantId);
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[foreignRoleId],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.InvalidRoles>()
			.Which.MissingRoleIds.Should().Equal(foreignRoleId);
	}

	[Fact]
	public async Task ItShouldRefuseTenantNotFoundWhenTenantDoesNotExist() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			Guid.NewGuid(),
			[],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.TenantNotFound>();
	}

	[Fact]
	public async Task ItShouldRefuseHasStaffAccountWhenEmailHasAStaffAccount() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue staff");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var staffEmail = InvitationServiceIssueTenantSpec._NewEmail();
		await InvitationServiceIssueTenantSpec._SeedAccountAsync(db, staffEmail, AccountScope.Staff, null);

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			staffEmail,
			tenantId,
			[],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.HasStaffAccount>();
	}

	[Fact]
	public async Task ItShouldRefuseAlreadyMemberWhenEmailIsAMemberOfTheTenant() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue member");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var memberEmail = InvitationServiceIssueTenantSpec._NewEmail();
		await InvitationServiceIssueTenantSpec._SeedAccountAsync(
			db,
			memberEmail,
			AccountScope.Tenant,
			tenantId
		);

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			memberEmail,
			tenantId,
			[],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.AlreadyMember>();
	}

	[Fact]
	public async Task ItShouldRefusePendingExistsWhenAnOpenInvitationExistsForTheEmail() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue pending");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var email = InvitationServiceIssueTenantSpec._NewEmail();
		var first = await InvitationServiceIssueTenantSpec._IssueAsync(scope, email, tenantId, [], RoleAssignmentActor.Staff(inviterId));
		first.Should().BeOfType<IssueTenantInvitationResult.Success>();

		var second = await InvitationServiceIssueTenantSpec._IssueAsync(scope, email, tenantId, [], RoleAssignmentActor.Staff(inviterId));

		second.Should().BeOfType<IssueTenantInvitationResult.PendingExists>();
	}

	[Fact]
	public async Task ItShouldRefuseTooManyRolesWhenRoleCountExceedsTheCap() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue cap");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var roleIds = new List<Guid>();
		for (var i = 0; i <= AppEnvironment.Instance.MAX_ROLES_PER_USER; i++) {
			roleIds.Add(await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(db, tenantId));
		}

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			roleIds,
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.TooManyRoles>();
	}

	[Fact]
	public async Task ItShouldIssueInvitationWhenARoleIsRepeated() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue repeated role");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var roleId = await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(db, tenantId);

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[roleId, roleId],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.Success>()
			.Which.Invitation.RoleIds.Should().Equal(roleId);
	}

	[Fact]
	public async Task ItShouldRefuseTenantNotFoundWhenTenantIsDeleted() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue deleted");
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");
		var tenant = await db.Tenant.SingleAsync(t => t.Id == tenantId);
		tenant.IsDeleted = true;
		await db.SaveChangesAsync();

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.TenantNotFound>();
	}

	[Fact]
	public async Task ItShouldIssueInvitationWhenTenantIsSuspended() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Issue suspended {Guid.NewGuid():N}",
			status: TenantStatus.Suspended
		);
		var inviterId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "inviter");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[],
			RoleAssignmentActor.Staff(inviterId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.Success>();
	}

	[Fact]
	public async Task ItShouldRefuseForbiddenWhenStaffActorWithoutFullAccessGrantsFullAccess() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue forbidden staff");
		var fullAccessRoleId = await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(
			db,
			tenantId,
			isFullAccess: true
		);
		var actorId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "actor");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[fullAccessRoleId],
			RoleAssignmentActor.Staff(actorId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.Forbidden>();
	}

	[Fact]
	public async Task ItShouldRefuseForbiddenWhenTenantActorWithoutFullAccessGrantsFullAccess() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue forbidden tenant");
		var fullAccessRoleId = await InvitationServiceIssueTenantSpec._SeedTenantRoleAsync(
			db,
			tenantId,
			isFullAccess: true
		);
		var actorId = await InvitationServiceIssueTenantSpec._SeedUserAsync(db, "actor");

		var result = await InvitationServiceIssueTenantSpec._IssueAsync(
			scope,
			InvitationServiceIssueTenantSpec._NewEmail(),
			tenantId,
			[fullAccessRoleId],
			RoleAssignmentActor.InTenant(actorId, tenantId)
		);

		result.Should().BeOfType<IssueTenantInvitationResult.Forbidden>();
	}

	private static string _NewEmail() {
		return $"issue-{Guid.NewGuid():N}@example.com";
	}

	private static async Task<IssueTenantInvitationResult> _IssueAsync(
		AsyncServiceScope scope,
		string email,
		Guid tenantId,
		List<Guid> roleIds,
		RoleAssignmentActor actor
	) {
		var service = scope.ServiceProvider.GetRequiredService<IInvitationService>();
		return await service.IssueTenantInvitationAsync(
			new IssueTenantInvitationArgs(email, tenantId, roleIds, actor)
		);
	}

	private static async Task<Guid> _SeedTenantRoleAsync(
		AppDbContext db,
		Guid tenantId,
		bool isFullAccess = false
	) {
		var role = Role.CreateTenantRole(
			tenantId,
			$"Issue role {Guid.NewGuid():N}",
			isFullAccess: isFullAccess
		);
		await db.Role.AddAsync(role);
		await db.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private static async Task<Guid> _SeedUserAsync(AppDbContext db, string emailPrefix) {
		var user = new User {
			Email = $"{emailPrefix}-{Guid.NewGuid():N}@example.com",
			Password = "hash",
			FirstName = "Issue",
			LastName = "Spec",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		await db.User.AddAsync(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private static async Task _SeedAccountAsync(
		AppDbContext db,
		string email,
		AccountScope scope,
		Guid? tenantId
	) {
		var user = new User {
			Email = email,
			Password = "hash",
			FirstName = "Issue",
			LastName = "Account",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		await db.User.AddAsync(user);
		await db.SaveChangesAsync();
		await db.UserAccount.AddAsync(new UserAccount {
			UserId = user.GetRequiredId(),
			Scope = scope,
			TenantId = tenantId,
		});
		await db.SaveChangesAsync();
	}
}
