using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public sealed record RunStaffBulkArgs(Guid ActorUserId, IReadOnlyList<Guid> TargetUserIds);

/// <summary>
/// The only place that answers "may this staff member act on that account?". A route
/// permission says WHAT an actor may do, not to WHOM. So every staff action that changes the
/// identity of a user MUST ask this guard first. A user who holds the full-access role, as staff
/// or in any organisation, needs a full-access actor; a staff colleague needs an actor who holds
/// every permission the colleague holds (the held-permissions rule of giving a role).
/// To protect one more route, add the same three lines as in <c>UpdateStaffUserEmail</c>.
/// </summary>
public interface IStaffTargetGuard {
	/// <summary>Is the target out of the actor's reach: full access the actor lacks, or staff permissions the actor does not hold?</summary>
	Task<bool> IsRefusedAsync(
		Guid actorUserId,
		Guid targetUserId,
		CancellationToken cancellationToken = default
	);

	/// <summary>Of these users, the ones <see cref="IsRefusedAsync"/> refuses (the actor's own account never is).</summary>
	Task<HashSet<Guid>> FindRefusedAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> targetUserIds,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// Runs a bulk action on the targets the actor may act on. The refused ones, the actor's own
	/// account included, are reported as failed items, like any other refusal of a bulk action.
	/// </summary>
	Task<BulkStaffUserActionResult> RunBulkAsync(
		RunStaffBulkArgs args,
		Func<IReadOnlyList<Guid>, CancellationToken, Task<BulkStaffUserActionResult>> operation,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class StaffTargetGuard : IStaffTargetGuard {
	public const string RefusalMessage =
		"Only a staff member with full access, or with all of this account's permissions, can act on it";

	private readonly AppDbContext _DbContext;

	public StaffTargetGuard(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<bool> IsRefusedAsync(
		Guid actorUserId,
		Guid targetUserId,
		CancellationToken cancellationToken = default
	) {
		return (await this.FindRefusedAsync(actorUserId, [targetUserId], cancellationToken)).Count > 0;
	}

	public async Task<BulkStaffUserActionResult> RunBulkAsync(
		RunStaffBulkArgs args,
		Func<IReadOnlyList<Guid>, CancellationToken, Task<BulkStaffUserActionResult>> operation,
		CancellationToken cancellationToken = default
	) {
		var others = args.TargetUserIds.Where(id => id != args.ActorUserId).ToList();
		var refused = await this.FindRefusedAsync(args.ActorUserId, others, cancellationToken);
		var result = await operation(
			others.Where(id => !refused.Contains(id)).ToList(),
			cancellationToken
		);
		var failed = result.FailedItems
			.Concat(refused.Select(
				id => new BulkStaffUserFailedItem(id, ResponseKeys.StaffFullAccessOnly.Value)
			))
			.ToList();
		if (others.Count < args.TargetUserIds.Count) {
			failed.Add(new BulkStaffUserFailedItem(args.ActorUserId, ResponseKeys.CannotActOnYourself.Value));
		}

		return new BulkStaffUserActionResult(result.SucceededCount, failed.Count, failed);
	}

	public async Task<HashSet<Guid>> FindRefusedAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> targetUserIds,
		CancellationToken cancellationToken = default
	) {
		if (targetUserIds.Count == 0 || await RoleAssignmentQueries.ActorHasFullAccessAsync(
			this._DbContext,
			RoleAssignmentActor.Staff(actorUserId),
			cancellationToken
		)) {
			return [];
		}

		// Suspended holders count too: reactivating or deleting one is as sensitive as editing it.
		var refused = (await (
			from ua in this._DbContext.UserAccount
			join uap in FullAccessRoleQueries.FullAccessAssignments(this._DbContext)
				on ua.Id equals uap.UserAccountId
			where !ua.IsDeleted
				&& targetUserIds.Contains(ua.UserId)
			select ua.UserId
		).ToListAsync(cancellationToken)).ToHashSet();

		// The same held-permissions rule as giving a role: act on a staff colleague only when you
		// hold every permission they hold. Acting on oneself is as before.
		var others = targetUserIds.Where(id => id != actorUserId && !refused.Contains(id)).ToList();
		if (others.Count == 0) {
			return refused;
		}

		var held = await new PermissionService(this._DbContext).GetPermissionsAsync(actorUserId);
		var theirs = await (
			from rp in this._DbContext.RolePermission.Where(RolePermission.GrantsIn(PermissionScope.Staff))
			join uar in this._DbContext.UserAccountRole on rp.RoleId equals uar.RoleId
			join ua in this._DbContext.UserAccount on uar.UserAccountId equals ua.Id
			where !ua.IsDeleted && ua.Scope == AccountScope.Staff && others.Contains(ua.UserId)
			select new { ua.UserId, rp.PermissionKey }
		).Distinct().ToListAsync(cancellationToken);
		foreach (var group in theirs.GroupBy(t => t.UserId)) {
			if (!RoleAssignmentQueries.MayGive(held, group.Select(t => t.PermissionKey).ToList())) {
				_ = refused.Add(group.Key);
			}
		}

		return refused;
	}
}
