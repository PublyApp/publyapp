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

	[Fact]
	public async Task ItShouldRefuseARevokeOfAnInvitationThatWasAccepted() {
		var (tenantId, invitationId) = await this._SeedTenantInvitationAsync();
		await using var acceptScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var invitation = await InvitationAcceptRevokeRaceSpec._LoadAsync(acceptScope, invitationId);
		await InvitationAcceptRevokeRaceSpec._AcceptTenantAsync(acceptScope, invitation);

		var revoked = await this._RevokeForTenantAsync(tenantId, invitationId);

		revoked.Should().BeOfType<TenantInvitationActionResult.NotPending>()
			.Which.Reason.Should().Be(InvitationNotPendingReason.Accepted);
		await this._AssertOneWinnerAsync(invitationId, InvitationStatus.Accepted, userExists: true, invitation.Email);
	}

	[Fact]
	public async Task ItShouldLetExactlyOneOfAConcurrentAcceptAndTenantRevokeWin() {
		for (var attempt = 0; attempt < 10; attempt++) {
			var (tenantId, invitationId) = await this._SeedTenantInvitationAsync();
			await using var acceptScope = this._Fixture.Factory.Services.CreateAsyncScope();
			var invitation = await InvitationAcceptRevokeRaceSpec._LoadAsync(acceptScope, invitationId);

			var acceptTask = InvitationAcceptRevokeRaceSpec._TryAsync(
				() => InvitationAcceptRevokeRaceSpec._AcceptTenantAsync(acceptScope, invitation)
			);
			var revokeTask = this._RevokeForTenantAsync(tenantId, invitationId);
			await Task.WhenAll(acceptTask, revokeTask);

			var accepted = await acceptTask;
			var revoked = await revokeTask is TenantInvitationActionResult.Success;
			(accepted ^ revoked).Should().BeTrue("exactly one of accept and revoke wins");
			await this._AssertOneWinnerAsync(
				invitationId,
				accepted ? InvitationStatus.Accepted : InvitationStatus.Revoked,
				userExists: accepted,
				invitation.Email
			);
		}
	}

	[Fact]
	public async Task ItShouldLetExactlyOneOfAConcurrentAcceptAndStaffRevokeWin() {
		for (var attempt = 0; attempt < 10; attempt++) {
			var seeded = await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);
			await using var acceptScope = this._Fixture.Factory.Services.CreateAsyncScope();
			var invitation = await InvitationAcceptRevokeRaceSpec._LoadAsync(acceptScope, seeded.Id);

			var acceptTask = InvitationAcceptRevokeRaceSpec._TryAsync(async () => {
				_ = await acceptScope.ServiceProvider.GetRequiredService<IInvitationAcceptanceService>()
					.AcceptStaffInvitationAsync(
						new AcceptStaffInvitationArgs(invitation, "Ada", "Lovelace", InvitationAcceptRevokeRaceSpec._PasswordHash)
					);
			});
			var revokeTask = this._RevokeForStaffAsync(seeded.Id);
			await Task.WhenAll(acceptTask, revokeTask);

			var accepted = await acceptTask;
			var revoked = await revokeTask is RevokeInvitationForStaffResult.Success;
			// Staff revoke answers Success for a revoke it performed and for an already-revoked
			// invitation; an accepted one is refused. Accepted and revoked are mutually exclusive.
			(accepted ^ revoked).Should().BeTrue("exactly one of accept and revoke wins");
			await this._AssertOneWinnerAsync(
				seeded.Id,
				accepted ? InvitationStatus.Accepted : InvitationStatus.Revoked,
				userExists: accepted,
				seeded.Email
			);
		}
	}

	private async Task<(Guid TenantId, Guid InvitationId)> _SeedTenantInvitationAsync() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Accept race {Guid.NewGuid():N}");
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		return (tenantId, invitationId);
	}

	private async Task<TenantInvitationActionResult> _RevokeForTenantAsync(Guid tenantId, Guid invitationId) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<IInvitationRevokeService>()
			.RevokeInvitationForTenantAsync(tenantId, invitationId);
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

	private static async Task<bool> _TryAsync(Func<Task> accept) {
		try {
			await accept();
			return true;
		} catch (InvitationNoLongerPendingException) {
			return false;
		}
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
