using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Services;

// The seat rule of an organisation (Tenant.MaxUsers), run against real Postgres: what counts as a
// place, the three paths that add a person, and the last place under parallel requests.
public sealed class TenantSeatsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public TenantSeatsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldCountMembersIncludingSuspendedAndOnlyOpenInvitations() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 4);
		await this._SeedMemberAsync(tenantId);
		await this._SeedMemberAsync(tenantId, AccountStatus.Suspended);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, expiresAt: DateTime.UtcNow.AddDays(-1)
		);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, status: InvitationStatus.Revoked
		);

		// 2 members + 1 open invitation = 3 of 4 places.
		(await this._CheckAsync(tenantId, 1)).HasRoom.Should().BeTrue();
		(await this._CheckAsync(tenantId, 2)).HasRoom.Should().BeFalse();
		(await this._CheckAsync(tenantId, 2)).Limit.Should().Be(4);
	}

	[Fact]
	public async Task ItShouldLetAnInviteeIntoThePlaceTheirInvitationHolds() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 2);
		await this._SeedMemberAsync(tenantId);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		(await TenantSeats.LockAndCheckRoomForInviteeAsync(db, tenantId, default))
			.HasRoom.Should().BeTrue();
		(await TenantSeats.LockAndCheckRoomForAsync(db, tenantId, 1, default))
			.HasRoom.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldRefuseEveryoneInAnOrganisationAlreadyAboveItsLimitWithoutTouchingMembers() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		await this._SeedMemberAsync(tenantId);
		await this._SeedMemberAsync(tenantId);

		(await this._CheckAsync(tenantId, 1)).HasRoom.Should().BeFalse();
		await using var db = this._Fixture.OpenDb();
		(await db.Context.UserAccount.CountAsync(a => a.TenantId == tenantId)).Should().Be(2);
	}

	[Fact]
	public async Task ItShouldRefuseAnInvitationWhenPendingInvitationsFillTheLimit() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);

		var first = await this._CreateInvitationAsync(tenantId);
		var second = await this._CreateInvitationAsync(tenantId);

		first.Should().BeOfType<CreateTenantInvitationResult.Success>();
		second.Should().BeOfType<CreateTenantInvitationResult.SeatLimitReached>()
			.Which.Limit.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldGiveTheLastPlaceToOneOfTwoParallelInvitations() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		await using var holdScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var holdDb = holdScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var hold = await holdDb.Database.BeginTransactionAsync();
		await TenantMembershipLockOrder.LockTenantRowsAsync(holdDb, [tenantId], default);
		var holdPid = await PostgresLockBarrier.GetBackendPidAsync(holdDb);

		var racers = new[] {
			Task.Run(() => this._CreateInvitationAsync(tenantId)),
			Task.Run(() => this._CreateInvitationAsync(tenantId)),
		};
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 2, holdPid);
		await hold.CommitAsync();
		var results = await Task.WhenAll(racers);

		results.OfType<CreateTenantInvitationResult.Success>().Should().ContainSingle();
		results.OfType<CreateTenantInvitationResult.SeatLimitReached>().Should().ContainSingle();
	}

	[Fact]
	public async Task ItShouldRefuseToLinkAnExistingUserWhenNoPlaceIsLeft() {
		var fullTenantId = await this._SeedTenantAsync(maxUsers: 1);
		await this._SeedMemberAsync(fullTenantId);
		var openTenantId = await this._SeedTenantAsync(maxUsers: 5);
		var userId = await this._SeedMemberAsync(openTenantId);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var result = await scope.ServiceProvider
			.GetRequiredService<ITenantUserCompanyMembershipService>()
			.AssignTenantUserCompaniesForStaffAsync(
				new AssignTenantUserCompaniesArgs(userId, [fullTenantId])
			);

		result.SucceededCount.Should().Be(0);
		result.FailedItems.Should().ContainSingle()
			.Which.Error.Should().Be("Limit of 1 people reached");
	}

	[Fact]
	public async Task ItShouldRefuseToRestoreARemovedMemberWhenNoPlaceIsLeft() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		var removedUserId = await this._SeedMemberAsync(tenantId, removed: true);
		await this._SeedMemberAsync(tenantId);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var result = await scope.ServiceProvider
			.GetRequiredService<ITenantUserCompanyMembershipService>()
			.AssignTenantUserCompaniesForStaffAsync(
				new AssignTenantUserCompaniesArgs(removedUserId, [tenantId])
			);

		result.FailedItems.Should().ContainSingle();
		await using var db = this._Fixture.OpenDb();
		(await db.Context.UserAccount.IgnoreQueryFilters()
			.SingleAsync(a => a.UserId == removedUserId && a.TenantId == tenantId))
			.IsDeleted.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldRefuseANewUserAcceptingWhenMembersAloneFillTheLimit() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		await this._SeedMemberAsync(tenantId);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId
		);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var invitation = await TenantSeatsSpec._LoadAsync(scope, invitationId);
		var accept = () => scope.ServiceProvider.GetRequiredService<IInvitationAcceptanceService>()
			.AcceptTenantInvitationAsync(new AcceptTenantInvitationArgs(invitation, "Ada", "L", "hash"));

		(await accept.Should().ThrowAsync<TenantSeatLimitReachedException>())
			.Which.Limit.Should().Be(1);
		await this._AssertStillPendingAsync(invitationId, invitation.Email);
	}

	[Fact]
	public async Task ItShouldRefuseAnExistingUserAcceptingWhenMembersAloneFillTheLimit() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		await this._SeedMemberAsync(tenantId);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(maxUsers: 5));
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId
		);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var invitation = await TenantSeatsSpec._LoadAsync(scope, invitationId);
		var accept = () => scope.ServiceProvider.GetRequiredService<IInvitationAcceptanceService>()
			.AcceptTenantInvitationForExistingUserAsync(invitation, userId);

		await accept.Should().ThrowAsync<TenantSeatLimitReachedException>();
		await this._AssertStillPendingAsync(invitationId, invitation.Email);
	}

	[Fact]
	public async Task ItShouldAcceptTheInvitationThatHoldsTheOnlyPlace() {
		var tenantId = await this._SeedTenantAsync(maxUsers: 1);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId
		);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var invitation = await TenantSeatsSpec._LoadAsync(scope, invitationId);
		var user = await scope.ServiceProvider.GetRequiredService<IInvitationAcceptanceService>()
			.AcceptTenantInvitationAsync(new AcceptTenantInvitationArgs(invitation, "Ada", "L", "hash"));

		user.Email.Should().Be(invitation.Email);
	}

	private async Task<TenantSeatCheck> _CheckAsync(Guid tenantId, int additional) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		return await TenantSeats.LockAndCheckRoomForAsync(db, tenantId, additional, default);
	}

	private async Task<CreateTenantInvitationResult> _CreateInvitationAsync(Guid tenantId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var inviter = await scope.ServiceProvider.GetRequiredService<AppDbContext>().User
			.SingleAsync(user => user.Email == TestConstants.StaffAdminEmail);
		var inviterId = inviter.GetRequiredId();
		return await scope.ServiceProvider.GetRequiredService<IInvitationService>()
			.CreateTenantInvitationAsync(new CreateTenantInvitationArgs(
				$"seat-{Guid.NewGuid():N}@example.com", tenantId, [], inviterId
			));
	}

	private Task<Guid> _SeedTenantAsync(int maxUsers) {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Seats {Guid.NewGuid():N}", maxUsers: maxUsers);
	}

	private async Task<Guid> _SeedMemberAsync(
		Guid tenantId,
		AccountStatus status = AccountStatus.Active,
		bool removed = false
	) {
		await using var handle = this._Fixture.OpenDb();
		var user = new User {
			Email = $"seat-member-{Guid.NewGuid():N}@example.com",
			Password = "hash",
			FirstName = "Seat",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		await handle.Context.User.AddAsync(user);
		await handle.Context.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.Status = status;
		await handle.Context.UserAccount.AddAsync(account);
		await handle.Context.SaveChangesAsync();
		if (removed) {
			account.IsDeleted = true;
			account.DeletedAt = DateTime.UtcNow;
			await handle.Context.SaveChangesAsync();
		}

		return user.GetRequiredId();
	}

	private static async Task<Invitation> _LoadAsync(AsyncServiceScope scope, Guid invitationId) {
		return await scope.ServiceProvider.GetRequiredService<AppDbContext>()
			.Invitation.SingleAsync(invitation => invitation.Id == invitationId);
	}

	private async Task _AssertStillPendingAsync(Guid invitationId, string email) {
		await using var db = this._Fixture.OpenDb();
		(await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId))
			.Status.Should().Be(InvitationStatus.Pending);
		(await db.Context.User.AnyAsync(u => u.Email == email)).Should().BeFalse();
	}
}
