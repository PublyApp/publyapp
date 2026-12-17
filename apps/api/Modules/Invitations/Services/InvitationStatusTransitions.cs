using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Invitations.Entities;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>
/// The conditional UPDATEs (<c>WHERE status = pending</c>) that decide an accept against a
/// revoke: when they race the database lets exactly one of them change the row and the loser
/// sees zero rows. The accept methods still call <c>Invitation.Accept</c> afterwards; that save
/// only repeats the values this UPDATE already wrote inside the locked transaction.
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
