using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public sealed record RunStaffBulkArgs(Guid ActorUserId, IReadOnlyList<Guid> TargetUserIds);

/// <summary>
/// The only place that answers "may this staff member act on that staff account?". A route
/// permission says WHAT an actor may do, not to WHOM: changing the e-mail of a full-access
/// colleague, then asking for a password reset, hands over every right. So every staff action
/// whose target is a staff user MUST ask this guard first. Only a full-access actor may act on a
/// full-access staff account (the staff twin of the tenant check in
/// <c>TenantUserMembershipOperations.ActorMayActOnAsync</c>).
/// </summary>
public interface IStaffTargetGuard {
	/// <summary>Is the target a full-access staff account the actor may not act on?</summary>
	Task<bool> IsRefusedAsync(
		Guid actorUserId,
		Guid targetUserId,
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
		"Only a full-access staff member can act on a full-access staff account";

	private readonly AppDbContext _DbContext;

	public StaffTargetGuard(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<bool> IsRefusedAsync(
		Guid actorUserId,
		Guid targetUserId,
		CancellationToken cancellationToken = default
	) {
		return (await this._FindRefusedAsync(actorUserId, [targetUserId], cancellationToken)).Count > 0;
	}

	public async Task<BulkStaffUserActionResult> RunBulkAsync(
		RunStaffBulkArgs args,
		Func<IReadOnlyList<Guid>, CancellationToken, Task<BulkStaffUserActionResult>> operation,
		CancellationToken cancellationToken = default
	) {
		var others = args.TargetUserIds.Where(id => id != args.ActorUserId).ToList();
		var refused = await this._FindRefusedAsync(args.ActorUserId, others, cancellationToken);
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

	private async Task<HashSet<Guid>> _FindRefusedAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> targetUserIds,
		CancellationToken cancellationToken
	) {
		if (targetUserIds.Count == 0 || await RoleAssignmentQueries.ActorHasFullAccessAsync(
			this._DbContext,
			RoleAssignmentActor.Staff(actorUserId),
			cancellationToken
		)) {
			return [];
		}

		// Suspended holders count too: reactivating or deleting one is as sensitive as editing it.
		return (await (
			from ua in this._DbContext.UserAccount
			join uap in FullAccessRoleQueries.FullAccessAssignments(this._DbContext)
				on ua.Id equals uap.UserAccountId
			where ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
				&& targetUserIds.Contains(ua.UserId)
			select ua.UserId
		).ToListAsync(cancellationToken)).ToHashSet();
	}
}
