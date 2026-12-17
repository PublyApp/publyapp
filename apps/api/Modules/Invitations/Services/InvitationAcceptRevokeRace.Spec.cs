using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Invitations.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Services;

// An accept and a revoke of the same invitation must have exactly one winner: the loser
// changes nothing (an accept loser also creates no user), whichever order they land in.
public sealed class InvitationAcceptRevokeRaceSpec : IClassFixture<ApiFixture> {
	private const string _PasswordHash = "not-a-real-hash";
	private readonly ApiFixture _Fixture;

	public InvitationAcceptRevokeRaceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldRefuseAnAcceptThatReadTheInvitationBeforeItWasRevoked() {
		var (tenantId, invitationId) = await this._SeedTenantInvitationAsync();
		await using var staleScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var staleInvitation = await InvitationAcceptRevokeRaceSpec._LoadAsync(staleScope, invitationId);

		var revoked = await this._RevokeForTenantAsync(tenantId, invitationId);
		var accept = () => InvitationAcceptRevokeRaceSpec._AcceptTenantAsync(staleScope, staleInvitation);

		revoked.Should().BeOfType<TenantInvitationActionResult.Success>();
		await accept.Should().ThrowAsync<InvitationNoLongerPendingException>();
		await this._AssertOneWinnerAsync(invitationId, InvitationStatus.Revoked, userExists: false, staleInvitation.Email);
	}

	// The revoke side is forced to overlap: an accept holds the row (uncommitted), the revoke has
	// already read the invitation as pending and parks on its conditional UPDATE, and only then
	// does the accept commit. Dropping `status = pending` from that UPDATE turns these red.
	[Fact]
	public async Task ItShouldRefuseATenantRevokeThatReadTheInvitationBeforeItWasAccepted() {
		var (tenantId, invitationId) = await this._SeedTenantInvitationAsync();

		var result = await this._RevokeWhileAcceptHoldsTheRowAsync(
			invitationId,
			() => this._RevokeForTenantAsync(tenantId, invitationId)
		);

		result.Should().BeOfType<TenantInvitationActionResult.NotPending>()
			.Which.Reason.Should().Be(InvitationNotPendingReason.Accepted);
		await this._AssertStatusAsync(invitationId, InvitationStatus.Accepted);
	}

	[Fact]
	public async Task ItShouldRefuseAStaffRevokeThatReadTheInvitationBeforeItWasAccepted() {
		var seeded = await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);

		var result = await this._RevokeWhileAcceptHoldsTheRowAsync(
			seeded.Id,
			() => this._RevokeForStaffAsync(seeded.Id)
		);

		result.Should().BeOfType<RevokeInvitationForStaffResult.AlreadyAccepted>();
		await this._AssertStatusAsync(seeded.Id, InvitationStatus.Accepted);
	}

	[Fact]
	public async Task ItShouldReportABulkRevokedInvitationAcceptedMeanwhileAsAlreadyAccepted() {
		var seeded = await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);

		var result = await this._RevokeWhileAcceptHoldsTheRowAsync(
			seeded.Id,
			async () => {
				await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
				return await scope.ServiceProvider.GetRequiredService<IInvitationRevokeService>()
					.BulkRevokeStaffInvitationsAsync([seeded.Id]);
			}
		);

		result.SucceededCount.Should().Be(0);
		result.FailedItems.Should().ContainSingle()
			.Which.Reason.Should().Be(BulkStaffInvitationActionFailureReasons.AlreadyAccepted);
		await this._AssertStatusAsync(seeded.Id, InvitationStatus.Accepted);
	}

	private async Task<TResult> _RevokeWhileAcceptHoldsTheRowAsync<TResult>(
		Guid invitationId,
		Func<Task<TResult>> revoke
	) {
		await using var acceptScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var acceptDb = acceptScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var acceptTx = await acceptDb.Database.BeginTransactionAsync();
		await InvitationStatusTransitions.AcceptPendingOrThrowAsync(
			acceptDb, invitationId, DateTime.UtcNow, CancellationToken.None
		);
		var acceptPid = await PostgresLockBarrier.GetBackendPidAsync(acceptDb);

		var revokeTask = Task.Run(revoke);
		await PostgresLockBarrier.WaitUntilBlockedAsync(
			this._Fixture.Factory.Services, 1, acceptPid
		);
		await acceptTx.CommitAsync();

		return await revokeTask;
	}

	private async Task<(Guid TenantId, Guid InvitationId)> _SeedTenantInvitationAsync() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Accept race {Guid.NewGuid():N}");
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		return (tenantId, invitationId);
	}

	private async Task<TenantInvitationActionResult> _RevokeForTenantAsync(Guid tenantId, Guid invitationId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<IInvitationRevokeService>()
			.RevokeInvitationForTenantAsync(
				new TenantInvitationActionArgs(tenantId, Guid.NewGuid(), invitationId)
			);
	}

	private async Task<RevokeInvitationForStaffResult> _RevokeForStaffAsync(Guid invitationId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<IInvitationRevokeService>()
			.RevokeInvitationForStaffAsync(invitationId);
	}

	private static async Task<Invitation> _LoadAsync(AsyncServiceScope scope, Guid invitationId) {
		return await scope.ServiceProvider.GetRequiredService<AppDbContext>()
			.Invitation.SingleAsync(invitation => invitation.Id == invitationId);
	}

	private static async Task _AcceptTenantAsync(AsyncServiceScope scope, Invitation invitation) {
		_ = await scope.ServiceProvider.GetRequiredService<IInvitationAcceptanceService>()
			.AcceptTenantInvitationAsync(
				new AcceptTenantInvitationArgs(invitation, "Ada", "Lovelace", InvitationAcceptRevokeRaceSpec._PasswordHash)
			);
	}

	private async Task _AssertStatusAsync(Guid invitationId, InvitationStatus expected) {
		await using var db = this._Fixture.OpenDb();
		var row = await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId);
		row.Status.Should().Be(expected);
	}

	private async Task _AssertOneWinnerAsync(
		Guid invitationId,
		InvitationStatus expected,
		bool userExists,
		string email
	) {
		await using var db = this._Fixture.OpenDb();
		var row = await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId);
		row.Status.Should().Be(expected);
		(row.AcceptedAt is not null).Should().Be(expected == InvitationStatus.Accepted);
		(row.RevokedAt is not null).Should().Be(expected == InvitationStatus.Revoked);
		(await db.Context.User.AnyAsync(u => u.Email == email)).Should().Be(userExists);
	}
}
