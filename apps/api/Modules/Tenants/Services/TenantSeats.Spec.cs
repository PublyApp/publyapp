using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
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
			.Which.Should().Match<TenantUserCompanyBulkActionFailedItem>(item =>
				item.Error == "Limit of 1 person reached" && item.Limit == 1
				&& item.TranslationKey == "tenant-seat-limit-reached");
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

	[Fact]
	public async Task ItShouldNotDeadlockAnInviteWithAnIdentityHolder() {
		var tenantId = await this._SeedTenantAsync(10);
		var actorId = await this._SeedMemberAsync(tenantId);

		await this._RaceAgainstIdentityHolderAsync(actorId, tenantId, sp => sp
			.GetRequiredService<IInvitationService>()
			.CreateTenantInvitationAsync(new CreateTenantInvitationArgs(
				$"seat-{Guid.NewGuid():N}@example.com", tenantId, [], actorId
			)), PostgresLockBarrier.WaitUntilSettledAsync);
	}

	// An accept writes the invitation, whose foreign key points at the inviter: it must not end
	// up waiting for the inviter's row while it holds the organisation row.
	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldNotDeadlockAnAcceptanceWithAHolderOfTheInviterIdentity(bool existingUser) {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(10));
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		await using var db = this._Fixture.OpenDb();
		var inviterId = (await db.Context.Invitation.SingleAsync(i => i.Id == invitationId)).InvitedByUserId;

		await this._RaceAgainstIdentityHolderAsync(
			inviterId,
			tenantId,
			sp => TenantSeatsSpec._AcceptAsync(sp, invitationId, existingUser ? userId : null),
			PostgresLockBarrier.WaitUntilSettledAsync
		);
	}

	// Staff linking takes the organisation row, then revokes the invitation: an accept parked on
	// the organisation row must not hold the invitation yet.
	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldTakeTheOrganisationRowBeforeTheInvitationWhenAccepting(bool existingUser) {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(10));
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		var accept = () => this._RaceAgainstHolderAsync(
			db => TenantMembershipLockOrder.LockTenantRowsAsync(db, [tenantId], default),
			sp => TenantSeatsSpec._AcceptAsync(sp, invitationId, existingUser ? userId : null),
			db => InvitationStatusTransitions.RevokePendingAsync(db, [invitationId], DateTime.UtcNow, default)
		);

		await accept.Should().ThrowAsync<InvitationNoLongerPendingException>();
	}

	// A bulk role deletion locks roles in id order: an invite or an accept that carries several
	// roles must reach them in the same order (EF sorts the inserts by key).
	[Theory]
	[InlineData("invite")]
	[InlineData("accept-new")]
	[InlineData("accept-existing")]
	public async Task ItShouldTakeSeveralRolesInIdOrder(string path) {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(10));
		var roles = new List<Guid> {
			await RoleTestHelper.SeedTenantRoleWithNameAsync(this._Fixture, tenantId, "A"),
			await RoleTestHelper.SeedTenantRoleWithNameAsync(this._Fixture, tenantId, "B"),
		}.OrderBy(id => id).ToList();
		List<Guid> reversed = [roles[1], roles[0]];
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, roleIds: reversed
		);

		await this._RaceAgainstHolderAsync(
			db => TenantMembershipLockOrder.LockRoleRowsAsync(db, [roles[0]], default),
			sp => path == "invite"
				? TenantSeatsSpec._InviteAsync(sp, tenantId, $"seat-{Guid.NewGuid():N}@example.com", reversed)
				: TenantSeatsSpec._AcceptAsync(sp, invitationId, path == "accept-existing" ? userId : null),
			db => TenantMembershipLockOrder.LockRoleRowsAsync(db, [roles[1]], default)
		);
	}

	// Restoring a member purges their old role links, then links the default role: the role row
	// comes first, as in a role deletion.
	[Fact]
	public async Task ItShouldTakeTheDefaultRoleBeforeTheOldLinksWhenRestoringAMember() {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(tenantId, removed: true);
		var oldRoleId = await RoleTestHelper.SeedTenantRoleWithNameAsync(this._Fixture, tenantId, "Old");
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount.IgnoreQueryFilters().SingleAsync(a => a.UserId == userId);
		var defaultRole = Role.CreateTenantRole(tenantId, $"Default {Guid.NewGuid():N}", isDefault: true);
		await db.Context.Role.AddAsync(defaultRole);
		await db.Context.UserAccountRole.AddAsync(
			new UserAccountRole { UserAccountId = account.GetRequiredId(), RoleId = oldRoleId }
		);
		await db.Context.SaveChangesAsync();

		await this._RaceAgainstHolderAsync(
			holder => TenantMembershipLockOrder.LockRoleRowsAsync(holder, [defaultRole.GetRequiredId()], default),
			sp => sp.GetRequiredService<ITenantUserCompanyMembershipService>()
				.AssignTenantUserCompaniesForStaffAsync(new AssignTenantUserCompaniesArgs(userId, [tenantId])),
			holder => TenantMembershipLockOrder.LockAndMaterializeLinksForRolesAsync(holder, [oldRoleId], default)
		);
	}

	// A staff unassign holds the organisation row, then writes an audit entry whose foreign key
	// points at the staff member: their row may be held by someone who wants the organisation.
	[Fact]
	public async Task ItShouldNotDeadlockAStaffUnassignWithAHolderOfTheActorIdentity() {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(tenantId);
		var roleId = await RoleTestHelper.SeedTenantRoleWithNameAsync(this._Fixture, tenantId, "Extra");
		await using var db = this._Fixture.OpenDb();
		var accountId = (await db.Context.UserAccount.SingleAsync(a => a.UserId == userId)).GetRequiredId();
		await db.Context.UserAccountRole.AddAsync(new UserAccountRole { UserAccountId = accountId, RoleId = roleId });
		await db.Context.SaveChangesAsync();
		var staffId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"seat-staff-{Guid.NewGuid():N}@example.com"
		);

		await this._RaceAgainstIdentityHolderAsync(
			staffId,
			tenantId,
			sp => sp.GetRequiredService<ITenantRoleAsStaffService>().SetTenantRoleUserAsync(
				new SetTenantRoleUserArgs(tenantId, roleId, accountId, ActorUserId: staffId)
			),
			PostgresLockBarrier.WaitUntilSettledAsync
		);
	}

	// Staff and organisation accounts are exclusive: giving a staff account to a person waits for
	// their identity row, so it sees the membership an acceptance is committing.
	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldRefuseAStaffAccountToAPersonWhoIsJoiningAnOrganisation(bool throughRole) {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(tenantId, removed: true);
		var email = await this._EmailOfAsync(userId);
		object? result = null;
		await using var adminDb = this._Fixture.OpenDb();
		var adminId = await adminDb.Context.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.Select(user => user.GetRequiredId())
			.FirstAsync();

		await this._RaceAgainstHolderAsync(
			db => TenantMembershipLockOrder.LockUserIdentityRowsAsync(db, [userId], default),
			async sp => result = throughRole
				? await sp.GetRequiredService<IStaffRoleAsStaffService>().CreateStaffRoleAsync(new CreateStaffRoleArgs(
					$"Seat {Guid.NewGuid():N}", null, [AppPermissions.Staff.Roles.GET_FOR_STAFF.Key], [email], adminId, null, null
				))
				: await sp.GetRequiredService<ICreateStaffUserService>().CreateStaffUserAsync(
					new CreateStaffUserArgs(email, "L", "Ada", null, "hash", SendNotification: false)
				),
			async db => {
				await db.UserAccount.AddAsync(UserAccount.CreateTenantAccount(userId, tenantId));
				await db.SaveChangesAsync();
			}
		);

		(result is CreateStaffUserServiceResult.UserHasTenantOrProjectAccounts
			or CreateStaffRoleResult.UsersWithConflictingAccounts).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldNotDeadlockAnExistingUserAcceptanceWithAnIdentityHolder() {
		var tenantId = await this._SeedTenantAsync(10);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(10));
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		await this._RaceAgainstIdentityHolderAsync(userId, tenantId, async sp => {
			var invitation = await sp.GetRequiredService<AppDbContext>().Invitation
				.SingleAsync(i => i.Id == invitationId);
			_ = await sp.GetRequiredService<IInvitationAcceptanceService>()
				.AcceptTenantInvitationForExistingUserAsync(invitation, userId);
		});
	}

	[Fact]
	public async Task ItShouldLinkAPersonWhoseOwnInvitationHoldsTheLastPlaceAndRevokeIt() {
		var tenantId = await this._SeedTenantAsync(1);
		var userId = await this._SeedMemberAsync(await this._SeedTenantAsync(10));
		var email = await this._EmailOfAsync(userId);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, email
		);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var result = await scope.ServiceProvider.GetRequiredService<ITenantUserCompanyMembershipService>()
			.AssignTenantUserCompaniesForStaffAsync(new AssignTenantUserCompaniesArgs(userId, [tenantId]));

		result.FailedItems.Should().BeEmpty();
		result.RevokedInvitationIds.Should().Equal(invitationId);
		await using var db = this._Fixture.OpenDb();
		(await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId))
			.Status.Should().Be(InvitationStatus.Revoked);
		(await TenantSeats.LockAndCheckRoomForAsync(db.Context, tenantId, 1, default))
			.HasRoom.Should().BeFalse("the linked person now holds the only place");
	}

	[Fact]
	public async Task ItShouldKeepTheInviteeAndRefuseTheInviteWhenAnAcceptRacesAnInvite() {
		var tenantId = await this._SeedTenantAsync(1);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		var (accept, invite) = await this._RaceAsync(
			tenantId,
			sp => TenantSeatsSpec._AcceptNewUserAsync(sp, invitationId),
			sp => TenantSeatsSpec._InviteNewEmailAsync(sp, tenantId)
		);

		accept.Should().BeNull();
		invite.Should().BeOfType<CreateTenantInvitationResult.SeatLimitReached>();
	}

	[Fact]
	public async Task ItShouldLetOnlyOneOfTwoParallelAcceptancesTakeTheLastPlace() {
		var tenantId = await this._SeedTenantAsync(1);
		var first = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		var second = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);

		var (a, b) = await this._RaceAsync(
			tenantId,
			sp => TenantSeatsSpec._AcceptNewUserAsync(sp, first),
			sp => TenantSeatsSpec._AcceptNewUserAsync(sp, second)
		);

		new[] { a, b }.Count(error => error is TenantSeatLimitReachedException).Should().Be(1);
		new[] { a, b }.Count(error => error is null).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldTakeOnePlaceForTwoParallelInvitationsToTheSameEmail() {
		var tenantId = await this._SeedTenantAsync(5);
		var email = $"seat-same-{Guid.NewGuid():N}@example.com";

		var (a, b) = await this._RaceAsync(
			tenantId,
			sp => TenantSeatsSpec._InviteAsync(sp, tenantId, email),
			sp => TenantSeatsSpec._InviteAsync(sp, tenantId, email)
		);

		new[] { a, b }.OfType<CreateTenantInvitationResult.Success>().Should().ContainSingle();
		new[] { a, b }.OfType<CreateTenantInvitationResult.PendingExists>().Should().ContainSingle();
	}

	// Two actions start while another transaction holds the organisation row, then run together.
	private async Task<(T1, T2)> _RaceAsync<T1, T2>(
		Guid tenantId,
		Func<IServiceProvider, Task<T1>> first,
		Func<IServiceProvider, Task<T2>> second
	) {
		await using var holdScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var holdDb = holdScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var hold = await holdDb.Database.BeginTransactionAsync();
		await TenantMembershipLockOrder.LockTenantRowsAsync(holdDb, [tenantId], default);
		var holdPid = await PostgresLockBarrier.GetBackendPidAsync(holdDb);

		var a = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await first(scope.ServiceProvider);
		});
		var b = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await second(scope.ServiceProvider);
		});
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 2, holdPid);
		await hold.CommitAsync();

		return (await a, await b);
	}

	private Task _RaceAgainstIdentityHolderAsync(
		Guid userId,
		Guid tenantId,
		Func<IServiceProvider, Task> act,
		Func<IServiceProvider, Task, int, int, CancellationToken, Task>? waitUntilReady = null
	) {
		return this._RaceAgainstHolderAsync(
			db => TenantMembershipLockOrder.LockUserIdentityRowsAsync(db, [userId], default),
			act,
			db => TenantMembershipLockOrder.LockTenantRowsAsync(db, [tenantId], default),
			waitUntilReady
		);
	}

	// Another transaction takes one row, the action runs until it parks behind it (or, with
	// WaitUntilSettledAsync, finishes), then that transaction takes its next row and commits.
	// PostgreSQL fails one side when the action already holds that next row.
	private async Task _RaceAgainstHolderAsync(
		Func<AppDbContext, Task> takeFirst,
		Func<IServiceProvider, Task> act,
		Func<AppDbContext, Task> takeNext,
		Func<IServiceProvider, Task, int, int, CancellationToken, Task>? waitUntilReady = null
	) {
		await using var holdScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var holdDb = holdScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var hold = await holdDb.Database.BeginTransactionAsync();
		await takeFirst(holdDb);
		var holdPid = await PostgresLockBarrier.GetBackendPidAsync(holdDb);
		var racer = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			await act(scope.ServiceProvider);
		});
		var services = this._Fixture.Factory.Services;
		await (waitUntilReady is null
			? PostgresLockBarrier.WaitUntilBlockedAsync(services, 1, holdPid)
			: waitUntilReady(services, racer, holdPid, 1, default));
		await takeNext(holdDb);
		await hold.CommitAsync();
		await racer;
	}

	private static async Task<CreateTenantInvitationResult> _InviteNewEmailAsync(IServiceProvider sp, Guid tenantId) {
		return await TenantSeatsSpec._InviteAsync(sp, tenantId, $"seat-{Guid.NewGuid():N}@example.com");
	}

	private static async Task<CreateTenantInvitationResult> _InviteAsync(
		IServiceProvider sp,
		Guid tenantId,
		string email,
		List<Guid>? roleIds = null
	) {
		var inviter = await sp.GetRequiredService<AppDbContext>().User
			.SingleAsync(user => user.Email == TestConstants.StaffAdminEmail);
		return await sp.GetRequiredService<IInvitationService>().CreateTenantInvitationAsync(
			new CreateTenantInvitationArgs(email, tenantId, roleIds ?? [], inviter.GetRequiredId())
		);
	}

	private static async Task _AcceptAsync(IServiceProvider sp, Guid invitationId, Guid? existingUserId) {
		var invitation = await sp.GetRequiredService<AppDbContext>().Invitation
			.SingleAsync(i => i.Id == invitationId);
		var service = sp.GetRequiredService<IInvitationAcceptanceService>();
		_ = existingUserId is Guid userId
			? await service.AcceptTenantInvitationForExistingUserAsync(invitation, userId)
			: await service.AcceptTenantInvitationAsync(
				new AcceptTenantInvitationArgs(invitation, "Ada", "L", "hash")
			);
	}

	// Null when the invitation was accepted, else why not.
	private static async Task<Exception?> _AcceptNewUserAsync(IServiceProvider sp, Guid invitationId) {
		var invitation = await sp.GetRequiredService<AppDbContext>().Invitation
			.SingleAsync(i => i.Id == invitationId);
		try {
			_ = await sp.GetRequiredService<IInvitationAcceptanceService>().AcceptTenantInvitationAsync(
				new AcceptTenantInvitationArgs(invitation, "Ada", "L", "hash")
			);
			return null;
		} catch (TenantSeatLimitReachedException ex) {
			return ex;
		}
	}

	private async Task<string> _EmailOfAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return (await db.Context.User.AsNoTracking().SingleAsync(u => u.Id == userId)).Email;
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
