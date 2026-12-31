using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>An invitation row that carries the viewer's answers.</summary>
public interface IInvitationActionsCarrier {
	Guid Id { get; }
	bool? CanRevoke { get; set; }
	bool? CanSend { get; set; }
}

/// <summary>What one actor may do to one invitation: cancel it, and re-send or read its link.</summary>
public sealed record InvitationActions(bool CanRevoke, bool CanSend);

/// <summary>
/// Answers, for a whole page of invitations at once, what the actor may do to each, by the same
/// rules the action endpoints apply: cancelling needs full access only for an invitation to the
/// full-access role; re-sending or reading the link gives the roles, so it needs the right to give
/// each of them. Comfort for the screen (a constant number of queries): the endpoints still judge.
/// </summary>
public interface IInvitationViewerRights {
	Task<Dictionary<Guid, InvitationActions>> FindAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class InvitationViewerRights : IInvitationViewerRights {
	private readonly AppDbContext _DbContext;

	public InvitationViewerRights(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<Dictionary<Guid, InvitationActions>> FindAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default
	) {
		var ids = invitationIds.Distinct().ToList();
		var roleIdsByInvitation = (await this._DbContext.Invitation
			.AsNoTracking()
			.Include(invitation => invitation.InvitationRoles)
			.Where(invitation => invitation.Id != null && ids.Contains(invitation.Id.Value))
			.ToListAsync(cancellationToken))
			.ToDictionary(invitation => invitation.GetRequiredId(), invitation => invitation.RoleIds);
		var roleIds = roleIdsByInvitation.Values.SelectMany(roles => roles).Distinct().ToList();
		var fullAccessRoleIds = await this._DbContext.Role
			.Where(role => role.Id != null && roleIds.Contains(role.Id.Value) && role.IsFullAccess && !role.IsDeleted)
			.Select(role => role.Id ?? Guid.Empty)
			.ToListAsync(cancellationToken);
		var actorHasFullAccess = await RoleAssignmentQueries.ActorHasFullAccessAsync(this._DbContext, actor, cancellationToken);
		var givable = actor.TenantId is null
			? await RoleAssignmentQueries.FindGivableStaffRoleIdsAsync(this._DbContext, actor.UserId, roleIds, cancellationToken)
			: await RoleAssignmentQueries.FindGivableRoleIdsAsync(this._DbContext, actor, roleIds, cancellationToken);

		return roleIdsByInvitation.ToDictionary(
			entry => entry.Key,
			entry => new InvitationActions(
				actorHasFullAccess || !entry.Value.Any(fullAccessRoleIds.Contains),
				entry.Value.All(givable.Contains)
			)
		);
	}
}

public static class InvitationViewerRightsExtensions {
	/// <summary>
	/// Fills the answers on a page of rows. <paramref name="withSend"/> false leaves
	/// <c>CanSend</c> null, for a screen that has no re-send.
	/// </summary>
	public static async Task FillAsync(
		this IInvitationViewerRights viewerRights,
		RoleAssignmentActor actor,
		IReadOnlyCollection<IInvitationActionsCarrier> items,
		bool withSend,
		CancellationToken cancellationToken = default
	) {
		var actions = await viewerRights.FindAsync(actor, items.Select(item => item.Id).ToList(), cancellationToken);
		foreach (var item in items) {
			item.CanRevoke = actions[item.Id].CanRevoke;
			item.CanSend = withSend ? actions[item.Id].CanSend : null;
		}
	}
}
