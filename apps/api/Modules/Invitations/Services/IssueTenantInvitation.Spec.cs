using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Services;

// The one issuance entry for tenant invitations: one spec per outcome of the closed
// IssueTenantInvitationResult union, run against real Postgres through the service.
public sealed class IssueTenantInvitationSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public IssueTenantInvitationSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldIssueInvitationWithItsRoles() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue ok");
		var roleId = await IssueTenantInvitationSpec._SeedTenantRoleAsync(db, tenantId);
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			IssueTenantInvitationSpec._NewEmail(),
			tenantId,
			[roleId],
			inviterId
		);

		var success = result.Should().BeOfType<IssueTenantInvitationResult.Success>().Subject;
		success.Invitation.TenantId.Should().Be(tenantId);
		success.Token.Should().NotBeNullOrEmpty();
	}

	[Fact]
	public async Task ItShouldRefuseRolesThatDoNotBelongToTheTenant() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue roles");
		var otherTenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue other");
		var foreignRoleId = await IssueTenantInvitationSpec._SeedTenantRoleAsync(db, otherTenantId);
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			IssueTenantInvitationSpec._NewEmail(),
			tenantId,
			[foreignRoleId],
			inviterId
		);

		result.Should().BeOfType<IssueTenantInvitationResult.InvalidRoles>()
			.Which.MissingRoleIds.Should().Equal(foreignRoleId);
	}

	[Fact]
	public async Task ItShouldRefuseAnUnknownTenant() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			IssueTenantInvitationSpec._NewEmail(),
			Guid.NewGuid(),
			[],
			inviterId
		);

		result.Should().BeOfType<IssueTenantInvitationResult.TenantNotFound>();
	}

	[Fact]
	public async Task ItShouldRefuseAnEmailThatHasAStaffAccount() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue staff");
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");
		var staffEmail = IssueTenantInvitationSpec._NewEmail();
		await IssueTenantInvitationSpec._SeedAccountAsync(db, staffEmail, AccountScope.Staff, null);

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			staffEmail,
			tenantId,
			[],
			inviterId
		);

		result.Should().BeOfType<IssueTenantInvitationResult.HasStaffAccount>();
	}

	[Fact]
	public async Task ItShouldRefuseAnEmailThatIsAlreadyAMember() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue member");
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");
		var memberEmail = IssueTenantInvitationSpec._NewEmail();
		await IssueTenantInvitationSpec._SeedAccountAsync(
			db,
			memberEmail,
			AccountScope.Tenant,
			tenantId
		);

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			memberEmail,
			tenantId,
			[],
			inviterId
		);

		result.Should().BeOfType<IssueTenantInvitationResult.AlreadyMember>();
	}

	[Fact]
	public async Task ItShouldRefuseASecondOpenInvitationForTheSameEmail() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue pending");
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");
		var email = IssueTenantInvitationSpec._NewEmail();
		var first = await IssueTenantInvitationSpec._IssueAsync(scope, email, tenantId, [], inviterId);
		first.Should().BeOfType<IssueTenantInvitationResult.Success>();

		var second = await IssueTenantInvitationSpec._IssueAsync(scope, email, tenantId, [], inviterId);

		second.Should().BeOfType<IssueTenantInvitationResult.PendingExists>();
	}

	[Fact]
	public async Task ItShouldRefuseMoreRolesThanTheCap() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenantId = await TenantTestHelper.SeedTenantAsync(db, "Issue cap");
		var inviterId = await IssueTenantInvitationSpec._SeedUserAsync(db, "inviter");
		var roleIds = new List<Guid>();
		for (var i = 0; i <= AppEnvironment.Instance.MAX_ROLES_PER_USER; i++) {
			roleIds.Add(await IssueTenantInvitationSpec._SeedTenantRoleAsync(db, tenantId));
		}

		var result = await IssueTenantInvitationSpec._IssueAsync(
			scope,
			IssueTenantInvitationSpec._NewEmail(),
			tenantId,
			roleIds,
			inviterId
		);

		result.Should().BeOfType<IssueTenantInvitationResult.TooManyRoles>();
	}

	private static string _NewEmail() {
		return $"issue-{Guid.NewGuid():N}@example.com";
	}

	private static async Task<IssueTenantInvitationResult> _IssueAsync(
		AsyncServiceScope scope,
		string email,
		Guid tenantId,
		List<Guid> roleIds,
		Guid inviterId
	) {
		var service = scope.ServiceProvider.GetRequiredService<IInvitationService>();
		return await service.IssueTenantInvitationAsync(
			new IssueTenantInvitationArgs(email, tenantId, roleIds, inviterId)
		);
	}

	private static async Task<Guid> _SeedTenantRoleAsync(AppDbContext db, Guid tenantId) {
		var role = Role.CreateTenantRole(tenantId, $"Issue role {Guid.NewGuid():N}");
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
