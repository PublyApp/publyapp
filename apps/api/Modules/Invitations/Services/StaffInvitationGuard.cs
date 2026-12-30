using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>
/// A staff invitation link is a bearer credential: whoever accepts first owns the account with
/// the invited roles. So reading or resending an invitation needs the right to give the roles it
/// carries, exactly like creating it did; cancelling one gives nothing and only asks full access
/// for a full-access role (<see cref="RoleAssignmentQueries.CanAssignRolesAsync"/>). The tenant twin lives in <c>InvitationRevokeService</c>.
/// </summary>
public interface IStaffInvitationGuard {
	/// <summary>Of these staff invitations, the ones the actor may not act on.</summary>
	Task<HashSet<Guid>> FindRefusedAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default
	);

	/// <summary>Does the actor hold every permission of the roles this invitation carries? Link and resend give them; cancelling does not.</summary>
	Task<bool> HoldsRolePermissionsAsync(
		Guid actorUserId,
		Guid invitationId,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class StaffInvitationGuard : IStaffInvitationGuard {
	public const string RefusalMessage =
		"Only a full-access staff member can act on an invitation to the full-access role";

	private readonly AppDbContext _DbContext;

	public StaffInvitationGuard(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<HashSet<Guid>> FindRefusedAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default
	) {
		var actor = RoleAssignmentActor.Staff(actorUserId);
		// A full-access actor may give every role: skip the per-invitation checks.
		if (await RoleAssignmentQueries.ActorHasFullAccessAsync(this._DbContext, actor, cancellationToken)) {
			return [];
		}

		var invitations = await this._DbContext.Invitation
			.AsNoTracking()
			.Include(invitation => invitation.InvitationRoles)
			.Where(invitation =>
				invitation.Id != null
				&& invitationIds.Contains(invitation.Id.Value)
				&& invitation.Scope == InvitationScope.Staff
			)
			.ToListAsync(cancellationToken);

		var refused = new HashSet<Guid>();
		foreach (var invitation in invitations) {
			if (!await RoleAssignmentQueries.CanAssignRolesAsync(
				this._DbContext, actor, invitation.RoleIds, cancellationToken
			)) {
				refused.Add(invitation.GetRequiredId());
			}
		}

		return refused;
	}

	public async Task<bool> HoldsRolePermissionsAsync(
		Guid actorUserId,
		Guid invitationId,
		CancellationToken cancellationToken = default
	) {
		var invitation = await this._DbContext.Invitation
			.AsNoTracking()
			.Include(i => i.InvitationRoles)
			.FirstOrDefaultAsync(
				i => i.Id == invitationId && i.Scope == InvitationScope.Staff,
				cancellationToken
			);
		return invitation is null || await RoleAssignmentQueries.StaffHoldsRolePermissionsAsync(
			this._DbContext, new StaffRoleGrantArgs(actorUserId, invitation.RoleIds), cancellationToken
		);
	}
}
