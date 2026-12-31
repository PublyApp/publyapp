using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

/// <summary>
/// Answers, for a whole page of organisation members at once, which ones the actor may suspend,
/// reactivate, remove or change the roles of: the owner rule of
/// <see cref="TenantUserMembershipOperations.ActorMayActOnAsync"/> (a member holding full access
/// is closed to an actor without full access). Comfort for the screen, a constant number of
/// queries: the endpoints still judge.
/// </summary>
public interface ITenantMemberViewerRights {
	/// <summary>The (organisation, person) pairs among <paramref name="members"/> the actor may NOT act on.</summary>
	Task<HashSet<(Guid TenantId, Guid UserId)>> FindRefusedAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<(Guid TenantId, Guid UserId)> members,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// The people among <paramref name="userIds"/> a staff caller edits through the staff routes
	/// only: the edit endpoint answers « not found » for them, whoever the caller is.
	/// </summary>
	Task<HashSet<Guid>> FindEditedAsStaffOnlyAsync(
		IReadOnlyCollection<Guid> userIds,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class TenantMemberViewerRights : ITenantMemberViewerRights {
	private readonly AppDbContext _DbContext;

	public TenantMemberViewerRights(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<HashSet<(Guid TenantId, Guid UserId)>> FindRefusedAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<(Guid TenantId, Guid UserId)> members,
		CancellationToken cancellationToken = default
	) {
		if (members.Count == 0 || await RoleAssignmentQueries.ActorHasFullAccessAsync(
			this._DbContext, actor, cancellationToken
		)) {
			return [];
		}

		var tenantIds = members.Select(member => member.TenantId).Distinct().ToList();
		var userIds = members.Select(member => member.UserId).Distinct().ToList();
		var owners = await (
			from account in this._DbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
			join assignment in FullAccessRoleQueries.FullAccessAssignments(this._DbContext)
				on account.Id equals assignment.UserAccountId
			where tenantIds.Contains(account.TenantId ?? Guid.Empty) && userIds.Contains(account.UserId)
			select new { TenantId = account.TenantId ?? Guid.Empty, account.UserId }
		).ToListAsync(cancellationToken);
		var ownerPairs = owners.Select(owner => (owner.TenantId, owner.UserId)).ToHashSet();

		return members.Where(ownerPairs.Contains).ToHashSet();
	}

	public async Task<HashSet<Guid>> FindEditedAsStaffOnlyAsync(
		IReadOnlyCollection<Guid> userIds,
		CancellationToken cancellationToken = default
	) {
		if (userIds.Count == 0) {
			return [];
		}

		var staffUserIds = await this._DbContext.UserAccount
			.Where(UserAccount.IsLiveStaffAccount)
			.Where(account => userIds.Contains(account.UserId))
			.Select(account => account.UserId)
			.ToListAsync(cancellationToken);

		return staffUserIds.ToHashSet();
	}
}

public static class TenantMemberViewerRightsExtensions {
	/// <summary>Fills <c>CanBeChanged</c> on a page of members.</summary>
	public static async Task FillAsync<TItem>(
		this ITenantMemberViewerRights viewerRights,
		RoleAssignmentActor actor,
		IReadOnlyCollection<TItem> items,
		Func<TItem, (Guid TenantId, Guid UserId)> keyOf,
		Action<TItem, bool> setCanBeChanged,
		CancellationToken cancellationToken = default
	) {
		var refused = await viewerRights.FindRefusedAsync(
			actor, items.Select(keyOf).ToList(), cancellationToken
		);
		foreach (var item in items) {
			setCanBeChanged(item, !refused.Contains(keyOf(item)));
		}
	}
}
