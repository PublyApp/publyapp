using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Jobs;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Handlers.Staff;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

// Every spec seeds its own tenant, so none of them touches the shared Acme/TechStart data.
public sealed class InviteTenantUserForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public InviteTenantUserForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldCreateTheInvitationAndQueueItsEmailForTheCallersTenant() {
		var tenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var email = InviteTenantUserForTenantSpec._NewEmail();
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._InviteAsync(inviter, tenantId, new { email });

		response.StatusCode.Should().Be(HttpStatusCode.Created);
		var created = await response.Content.ReadFromJsonAsync<InvitationCreatedForTenant>();
		Assert.NotNull(created);
		await using var db = this._Fixture.OpenDb();
		var invitation = await db.Context.Invitation.SingleAsync(i => i.Id == created.InvitationId);
		invitation.TenantId.Should().Be(tenantId);
		invitation.Scope.Should().Be(InvitationScope.Tenant);
		invitation.Email.Should().Be(email);
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload?.Contains(created.InvitationId.ToString()) == true).Should().Be(1);
		var audit = await AuditLogTestHelper.GetLatestForActionAsync(
			db.Context,
			InvitationAuditActions.Invitation.Created,
			startedAt
		);
		audit.TargetId.Should().Be(created.InvitationId);
	}

	[Fact]
	public async Task ItShouldRefuseWhenTheOrganisationHasNoPlaceLeft() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var email = InviteTenantUserForTenantSpec._NewEmail();

		using var response = await this._InviteAsync(inviter, tenantId, new { email });

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldBeValidationProblemAsync(ResponseKeys.TenantSeatLimitReached.Value);
		(await this._InvitationExistsAsync(tenantId, email)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWithoutTheInvitationsCreatePermission() {
		var tenantId = await this._SeedTenantAsync();
		var viewer = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.VIEW.Key);

		using var response = await this._InviteAsync(viewer, tenantId, new { email = InviteTenantUserForTenantSpec._NewEmail() });

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseGrantingFullAccessWithoutHoldingFullAccessInThisTenant() {
		var tenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var fullAccessRoleId = await this._EnsureFullAccessRoleAsync(tenantId);
		var email = InviteTenantUserForTenantSpec._NewEmail();

		using var response = await this._InviteAsync(
			inviter,
			tenantId,
			new { email, roleIds = new[] { fullAccessRoleId } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.MemberRolesOwnerReserved.Value);
		(await this._InvitationExistsAsync(tenantId, email)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldLetAFullAccessMemberOfThisTenantGrantFullAccess() {
		var tenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var fullAccessRoleId = await this._EnsureFullAccessRoleAsync(tenantId);
		var email = InviteTenantUserForTenantSpec._NewEmail();

		using var response = await this._InviteAsync(
			owner,
			tenantId,
			new { email, roleIds = new[] { fullAccessRoleId } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.Created);
		(await this._InvitationExistsAsync(tenantId, email)).Should().BeTrue();
	}

	// A non-Owner naming a role of another tenant keeps the "role not found" answer (422), never "cannot give" (403).
	[Fact]
	public async Task ItShouldKeepTheNotFoundAnswerForAForeignRoleEvenFromANonOwner() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var foreign = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, otherTenantId, [AppPermissions.Tenant.Members.VIEW.Key]
		);

		using var response = await this._InviteAsync(
			inviter, tenantId, new { email = InviteTenantUserForTenantSpec._NewEmail(), roleIds = new[] { foreign } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task ItShouldRefuseInvitingWithARoleThatHasAPermissionTheInviterLacks() {
		var tenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var email = InviteTenantUserForTenantSpec._NewEmail();
		var heavy = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Invitations.CREATE.Key, AppPermissions.Tenant.Members.VIEW.Key]
		);

		using var response = await this._InviteAsync(inviter, tenantId, new { email, roleIds = new[] { heavy } });

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotGiveRoleWithUnheldPermissions.Value);
		(await this._InvitationExistsAsync(tenantId, email)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldLetAnInviterGiveARoleWithinTheirPermissionsAndAnOwnerGiveAnyRole() {
		var tenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var within = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Invitations.CREATE.Key]
		);
		var heavy = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Members.VIEW.Key]
		);

		using var byInviter = await this._InviteAsync(
			inviter, tenantId, new { email = InviteTenantUserForTenantSpec._NewEmail(), roleIds = new[] { within } }
		);
		using var byOwner = await this._InviteAsync(
			owner, tenantId, new { email = InviteTenantUserForTenantSpec._NewEmail(), roleIds = new[] { heavy } }
		);

		byInviter.StatusCode.Should().Be(HttpStatusCode.Created);
		byOwner.StatusCode.Should().Be(HttpStatusCode.Created);
	}

	[Fact]
	public async Task ItShouldNotCountFullAccessHeldInAnotherTenant() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);
		await this._GrantFullAccessInAsync(otherTenantId, inviter);
		var fullAccessRoleId = await this._EnsureFullAccessRoleAsync(tenantId);

		using var response = await this._InviteAsync(
			inviter,
			tenantId,
			new { email = InviteTenantUserForTenantSpec._NewEmail(), roleIds = new[] { fullAccessRoleId } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var email = InviteTenantUserForTenantSpec._NewEmail();

		using var response = await this._InviteAsync(owner, otherTenantId, new { email });

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._InvitationExistsAsync(otherTenantId, email)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenThePersonIsAlreadyAMember() {
		var tenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var existing = await this._SeedMemberAsync(tenantId);

		using var response = await this._InviteAsync(owner, tenantId, new { email = existing.Email });

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserAlreadyMemberOfTenant.Value);
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenAnInvitationIsAlreadyPending() {
		var tenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var email = InviteTenantUserForTenantSpec._NewEmail();
		using var first = await this._InviteAsync(owner, tenantId, new { email });
		first.StatusCode.Should().Be(HttpStatusCode.Created);

		using var response = await this._InviteAsync(owner, tenantId, new { email });

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.PendingInvitationExists.Value);
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenTheMemberAddressHasSpacesAround() {
		var tenantId = await this._SeedTenantAsync();
		var inviter = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.CREATE.Key);

		using var response = await this._InviteAsync(inviter, tenantId, new { email = $" {inviter.Email} " });

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
	}

	[Fact]
	public async Task ItShouldRefuseARoleThatBelongsToAnotherTenant() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var foreignRoleId = await this._SeedRoleAsync(otherTenantId);
		var email = InviteTenantUserForTenantSpec._NewEmail();

		using var response = await this._InviteAsync(
			owner,
			tenantId,
			new { email, roleIds = new[] { foreignRoleId } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldBeValidationProblemAsync(ResponseKeys.NotFound.Value);
		(await this._InvitationExistsAsync(tenantId, email)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous() {
		var tenantId = await this._SeedTenantAsync();

		using var response = await this._InviteAsync(null, tenantId, new { email = InviteTenantUserForTenantSpec._NewEmail() });

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	private sealed record Member(string Email, string Token);

	private static string _NewEmail() {
		return $"tenant-self-invite-{Guid.NewGuid():N}@example.com";
	}

	private static string _Url() {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Users.ForTenant.Root,
			Routes.Users.ForTenant.Invite
		);
	}

	private async Task<HttpResponseMessage> _InviteAsync(Member? member, Guid tenantId, object body) {
		using var request = new HttpRequestMessage(HttpMethod.Post, InviteTenantUserForTenantSpec._Url()) {
			Content = JsonContent.Create(body),
		};
		if (member is not null) {
			_ = request.WithSessionToken(member.Token);
		}
		_ = request.WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	private Task<Guid> _SeedTenantAsync(int maxUsers = 10) {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Self invite {Guid.NewGuid():N}", maxUsers: maxUsers);
	}

	private async Task<Member> _SeedMemberAsync(
		Guid tenantId,
		string? permissionKey = null,
		bool fullAccess = false
	) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture,
			tenantId,
			permissionKey is null ? [] : [permissionKey]
		);
		var member = new Member(
			email,
			await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword)
		);
		if (fullAccess) {
			await this._GrantFullAccessInAsync(tenantId, member);
		}
		return member;
	}

	// Full access is a role on the tenant account: a member of this tenant gets it through
	// its own account, and a member of ANOTHER tenant through a second account there.
	private async Task _GrantFullAccessInAsync(Guid tenantId, Member member) {
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User
			.Where(u => u.Email == member.Email)
			.Select(u => u.GetRequiredId())
			.SingleAsync();
		var account = await db.Context.UserAccount.SingleOrDefaultAsync(a =>
			a.UserId == userId && a.TenantId == tenantId && a.Scope == AccountScope.Tenant
		);
		if (account is null) {
			account = UserAccount.CreateTenantAccount(userId, tenantId);
			account.ValidateAccountType();
			await db.Context.UserAccount.AddAsync(account);
			await db.Context.SaveChangesAsync();
		}
		await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(
			db.Context,
			tenantId,
			account.GetRequiredId()
		);
	}

	private async Task<Guid> _EnsureFullAccessRoleAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		return await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
	}

	private async Task<Guid> _SeedRoleAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateTenantRole(
			tenantId,
			$"self-invite-role-{Guid.NewGuid():N}",
			"Role of another tenant"
		);
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<bool> _InvitationExistsAsync(Guid tenantId, string email) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.Invitation.AnyAsync(i =>
			i.TenantId == tenantId && i.Scope == InvitationScope.Tenant && i.Email == email
		);
	}
}
