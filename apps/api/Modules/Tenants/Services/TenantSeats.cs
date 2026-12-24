using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Tenants.Services;

/// <summary>Answer of <see cref="TenantSeats"/>: whether there is room, and the limit.</summary>
public readonly record struct TenantSeatCheck(bool HasRoom, int Limit);

/// <summary>
/// THE answer to "is there room for more people in this organisation" (<c>Tenant.MaxUsers</c>).
/// Every path that adds a person asks here, inside its own transaction. A static helper over the
/// caller's context (like <see cref="TenantMembershipLockOrder"/>) because services never call
/// each other. Suspended members keep their place, as in
/// <c>TenantAsStaffService.CountTenantUsersAsync</c>.
/// </summary>
internal static class TenantSeats {
	/// <summary>
	/// For a path that adds people who hold no place yet (a new invitation, a member linked or
	/// restored by staff): live memberships + pending invitations + <paramref name="additional"/>
	/// must fit in the limit. Locks the organisation row first, so two parallel requests cannot
	/// take the last place; the lock lasts until the caller's transaction ends. The open
	/// invitations of <paramref name="inviteeEmail"/> are left out of the count: that person's
	/// own invitation does not take a second place when they are linked directly.
	/// </summary>
	internal static Task<TenantSeatCheck> LockAndCheckRoomForAsync(
		AppDbContext dbContext,
		Guid tenantId,
		int additional,
		CancellationToken cancellationToken,
		string? inviteeEmail = null
	) {
		return TenantSeats._CheckAsync(
			dbContext, tenantId, additional, true, inviteeEmail, cancellationToken
		);
	}

	/// <summary>
	/// For an invitee accepting: their pending invitation already holds a place, so only live
	/// memberships + this person must fit. Same lock as <see cref="LockAndCheckRoomForAsync"/>.
	/// </summary>
	internal static Task<TenantSeatCheck> LockAndCheckRoomForInviteeAsync(
		AppDbContext dbContext,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		return TenantSeats._CheckAsync(dbContext, tenantId, 1, false, null, cancellationToken);
	}

	/// <summary>The English cause every refusal carries; clients translate from the key and limit.</summary>
	internal static string LimitReachedMessage(int limit) {
		return $"Limit of {limit} {(limit == 1 ? "person" : "people")} reached";
	}

	private static async Task<TenantSeatCheck> _CheckAsync(
		AppDbContext dbContext,
		Guid tenantId,
		int additional,
		bool countPendingInvitations,
		string? inviteeEmail,
		CancellationToken cancellationToken
	) {
		await TenantMembershipLockOrder.LockTenantRowsAsync(dbContext, [tenantId], cancellationToken);

		var limit = await dbContext.Tenant
			.AsNoTracking()
			.Where(tenant => tenant.Id == tenantId && !tenant.IsDeleted)
			.Select(tenant => (int?)tenant.MaxUsers)
			.FirstOrDefaultAsync(cancellationToken);
		if (limit is null) {
			// No such organisation: the caller's own not-found handling answers.
			return new TenantSeatCheck(true, 0);
		}

		var taken = await dbContext.UserAccount
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(account => account.TenantId == tenantId && !account.User.IsDeleted)
			.CountAsync(cancellationToken);
		if (countPendingInvitations) {
			taken += await dbContext.Invitation
				.Where(Invitation.IsOpen(DateTime.UtcNow))
				.Where(invitation => invitation.Scope == InvitationScope.Tenant
					&& invitation.TenantId == tenantId
					&& invitation.Email != inviteeEmail
					&& !invitation.IsDeleted)
				.CountAsync(cancellationToken);
		}

		return new TenantSeatCheck((long)taken + additional <= limit.Value, limit.Value);
	}
}
