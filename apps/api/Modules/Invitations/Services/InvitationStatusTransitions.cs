using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>
/// The conditional UPDATEs (<c>WHERE status = pending</c>) that decide an accept against a
/// revoke: the database lets exactly one change the row, the loser sees zero rows. The accept
/// methods' later <c>Invitation.Accept</c> save only repeats what this UPDATE already wrote.
/// </summary>
internal static class InvitationStatusTransitions {
	public static async Task<int> RevokePendingAsync(
		AppDbContext db,
		IReadOnlyCollection<Guid> invitationIds,
		DateTime utcNow,
		CancellationToken cancellationToken
	) {
		return await db.Invitation
			.Where(invitation =>
				invitation.Id != null
				&& invitationIds.Contains(invitation.Id.Value)
				&& invitation.Status == InvitationStatus.Pending
			)
			.ExecuteUpdateAsync(
				set => set
					.SetProperty(invitation => invitation.Status, InvitationStatus.Revoked)
					.SetProperty(invitation => invitation.RevokedAt, utcNow)
					.SetProperty(invitation => invitation.UpdatedAt, utcNow),
				cancellationToken
			);
	}

	/// <summary>
	/// Revokes the open tenant invitations addressed to <paramref name="email"/> (stored
	/// lower-cased) and returns their ids, for the caller's audit entries.
	/// </summary>
	public static async Task<List<Guid>> RevokeOpenForTenantEmailAsync(
		AppDbContext db,
		Guid tenantId,
		string email,
		DateTime utcNow,
		CancellationToken cancellationToken
	) {
		var ids = await db.Invitation
			.Where(Invitation.IsOpen(utcNow))
			.Where(invitation => invitation.Scope == InvitationScope.Tenant
				&& invitation.TenantId == tenantId
				&& invitation.Email == email
				&& !invitation.IsDeleted)
			.Select(invitation => invitation.Id ?? Guid.Empty)
			.ToListAsync(cancellationToken);
		_ = await InvitationStatusTransitions.RevokePendingAsync(db, ids, utcNow, cancellationToken);

		return ids;
	}

	/// <summary>
	/// Marks the invitation accepted when it is still pending; throws
	/// <see cref="InvitationNoLongerPendingException"/> when a revoke (or another accept) won.
	/// </summary>
	public static async Task AcceptPendingOrThrowAsync(
		AppDbContext db,
		Guid invitationId,
		DateTime utcNow,
		CancellationToken cancellationToken
	) {
		var updated = await db.Invitation
			.Where(invitation =>
				invitation.Id == invitationId && invitation.Status == InvitationStatus.Pending
			)
			.ExecuteUpdateAsync(
				set => set
					.SetProperty(invitation => invitation.Status, InvitationStatus.Accepted)
					.SetProperty(invitation => invitation.AcceptedAt, utcNow)
					.SetProperty(invitation => invitation.UpdatedAt, utcNow),
				cancellationToken
			);

		if (updated == 0) {
			throw new InvitationNoLongerPendingException(invitationId);
		}
	}
}

/// <summary>An accept lost the race against a revoke: the invitation is no longer pending.</summary>
public sealed class InvitationNoLongerPendingException : Exception {
	public InvitationNoLongerPendingException(Guid invitationId)
		: base($"Invitation {invitationId} is no longer pending") {
	}
}
