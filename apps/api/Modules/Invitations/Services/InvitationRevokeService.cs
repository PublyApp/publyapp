using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Services;

public interface IInvitationRevokeService {
	Task<RevokeInvitationForStaffResult> RevokeInvitationForStaffAsync(
		Guid invitationId,
		CancellationToken cancellationToken = default);

	Task<BulkStaffInvitationActionResult> BulkRevokeStaffInvitationsAsync(
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default);

	Task<RevokeInvitationForTenantAsStaffResult> RevokeInvitationForTenantAsStaffAsync(
		RevokeTenantInvitationAsStaffArgs args,
		CancellationToken cancellationToken = default);

	/// <summary>Tenant revoke: unlike staff, an already revoked or expired invitation is refused.</summary>
	Task<TenantInvitationActionResult> RevokeInvitationForTenantAsync(
		TenantInvitationActionArgs args,
		CancellationToken cancellationToken = default);
}

/// <summary>What one revoke attempt found; every public entry maps it to its own result.</summary>
internal enum InvitationRevokeOutcome {
	Revoked,
	NotFound,
	AlreadyAccepted,
	AlreadyRevoked,
	Expired
}

public abstract record RevokeInvitationForStaffResult {
	public sealed record Success : RevokeInvitationForStaffResult;

	public sealed record NotFound : RevokeInvitationForStaffResult;

	public sealed record AlreadyAccepted : RevokeInvitationForStaffResult;
}

public static class BulkStaffInvitationActionFailureReasons {
	public const string NotFound = "not_found";
	public const string AlreadyAccepted = "already_accepted";
	public const string Forbidden = "forbidden";
}

public record BulkStaffInvitationActionFailedItem(
	Guid InvitationId,
	string Reason
);

public record BulkStaffInvitationActionResult(
	int SucceededCount,
	int FailedCount,
	List<BulkStaffInvitationActionFailedItem> FailedItems
) : IBulkActionResult;

public sealed record RevokeTenantInvitationAsStaffArgs(Guid TenantId, Guid InvitationId, Guid ActorUserId);

public abstract record RevokeInvitationForTenantAsStaffResult {
	public sealed record Forbidden : RevokeInvitationForTenantAsStaffResult;

	public sealed record Success : RevokeInvitationForTenantAsStaffResult;

	public sealed record NotFound : RevokeInvitationForTenantAsStaffResult;

	public sealed record AlreadyAccepted : RevokeInvitationForTenantAsStaffResult;
}

[Service(ServiceLifetime.Scoped)]
public sealed class InvitationRevokeService : IInvitationRevokeService {
	private readonly AppDbContext _DbContext;
	private readonly ILogger<InvitationRevokeService> _Logger;

	public InvitationRevokeService(AppDbContext dbContext, ILogger<InvitationRevokeService> logger) {
		this._DbContext = dbContext;
		this._Logger = logger;
	}

	public async Task<RevokeInvitationForStaffResult> RevokeInvitationForStaffAsync(
		Guid invitationId,
		CancellationToken cancellationToken = default
	) {
		Invitation? invitation = await this._DbContext.Invitation
			.Where(inv => inv.Id == invitationId && inv.Scope == InvitationScope.Staff)
			.FirstOrDefaultAsync(cancellationToken);

		return await this._RevokeInvitationInternalAsync(
			invitation,
			cancellationToken
		);
	}

	// Hand-rolled (one SELECT + one conditional UPDATE) to avoid a round trip per id; it shares
	// _Classify with the per-item path. Side effects (audit log) stay at the handler layer.
	public async Task<BulkStaffInvitationActionResult> BulkRevokeStaffInvitationsAsync(
		IReadOnlyCollection<Guid> invitationIds,
		CancellationToken cancellationToken = default
	) {
		var requestedInvitationIds = invitationIds.Distinct().ToList();
		if (requestedInvitationIds.Count == 0) {
			return new BulkStaffInvitationActionResult(0, 0, []);
		}

		// 1 SELECT for all candidates, scope-filtered. Mirrors the per-item
		// RevokeInvitationForStaffAsync read predicate.
		var rows = await this._DbContext.Invitation
			.Where(inv =>
				inv.Id != null
				&& requestedInvitationIds.Contains(inv.Id.Value)
				&& inv.Scope == InvitationScope.Staff
			)
			.ToListAsync(cancellationToken);

		var foundById = rows.ToDictionary(inv => inv.GetRequiredId());
		var failedItems = new List<BulkStaffInvitationActionFailedItem>();
		var now = DateTime.UtcNow;
		var toRevoke = new List<Guid>();

		// Iterate over the requested ids (not over rows) so missing ids surface
		// as NotFound and the failed-items list preserves the requested order.
		foreach (var invitationId in requestedInvitationIds) {
			var failureReason = foundById.TryGetValue(invitationId, out var invitation)
				? this._ClassifyForBulk(invitation, toRevoke)
				: BulkStaffInvitationActionFailureReasons.NotFound;

			if (failureReason is not null) {
				failedItems.Add(new BulkStaffInvitationActionFailedItem(invitationId, failureReason));
			}
		}

		// One conditional UPDATE for every row still pending. An accept that won the race
		// leaves its row out of the count: those ids are reported as already accepted.
		var revoked = await InvitationStatusTransitions.RevokePendingAsync(
			this._DbContext, toRevoke, now, cancellationToken
		);
		if (revoked != toRevoke.Count) {
			var accepted = await this._DbContext.Invitation
				.AsNoTracking()
				.Where(inv =>
					inv.Id != null
					&& toRevoke.Contains(inv.Id.Value)
					&& inv.Status == InvitationStatus.Accepted
				)
				.Select(inv => inv.Id ?? Guid.Empty)
				.ToListAsync(cancellationToken);
			failedItems.AddRange(accepted.Select(id => new BulkStaffInvitationActionFailedItem(
				id, BulkStaffInvitationActionFailureReasons.AlreadyAccepted
			)));
		}

		return new BulkStaffInvitationActionResult(
			SucceededCount: requestedInvitationIds.Count - failedItems.Count,
			FailedCount: failedItems.Count,
			FailedItems: failedItems
		);
	}

	// Already revoked is a success no-op; accepted is a hard failure (its reason is
	// returned); anything else is queued for the one conditional revoke.
	private string? _ClassifyForBulk(Invitation invitation, List<Guid> toRevoke) {
		var outcome = this._Classify(invitation, refuseExpired: false);
		if (outcome == InvitationRevokeOutcome.AlreadyAccepted) {
			return BulkStaffInvitationActionFailureReasons.AlreadyAccepted;
		}

		if (outcome is null) {
			toRevoke.Add(invitation.GetRequiredId());
		}
		return null;
	}

	public async Task<RevokeInvitationForTenantAsStaffResult> RevokeInvitationForTenantAsStaffAsync(
		RevokeTenantInvitationAsStaffArgs args,
		CancellationToken cancellationToken = default
	) {
		Invitation? invitation = await this._DbContext.Invitation
			.Include(candidate => candidate.InvitationRoles)
			.Where(Invitation.OfTenant(args.TenantId, args.InvitationId))
			.FirstOrDefaultAsync(cancellationToken);

		// Same rule as the organisation side: cancelling an invitation that grants full access is
		// as privileged as issuing it.
		if (invitation is not null && !await RoleAssignmentQueries.CanAssignRolesAsync(
			this._DbContext,
			RoleAssignmentActor.Staff(args.ActorUserId),
			invitation.RoleIds,
			cancellationToken
		)) {
			return new RevokeInvitationForTenantAsStaffResult.Forbidden();
		}

		RevokeInvitationForStaffResult result = await this._RevokeInvitationInternalAsync(
			invitation,
			cancellationToken
		);

		return result switch {
			RevokeInvitationForStaffResult.Success =>
				new RevokeInvitationForTenantAsStaffResult.Success(),
			RevokeInvitationForStaffResult.AlreadyAccepted =>
				new RevokeInvitationForTenantAsStaffResult.AlreadyAccepted(),
			_ => new RevokeInvitationForTenantAsStaffResult.NotFound()
		};
	}

	public async Task<TenantInvitationActionResult> RevokeInvitationForTenantAsync(
		TenantInvitationActionArgs args,
		CancellationToken cancellationToken = default
	) {
		Invitation? invitation = await this._DbContext.Invitation
			.Include(candidate => candidate.InvitationRoles)
			.Where(Invitation.OfTenant(args.TenantId, args.InvitationId))
			.FirstOrDefaultAsync(cancellationToken);

		// Cancelling an invitation that grants full access is as privileged as issuing it.
		if (invitation is not null && !await RoleAssignmentQueries.CanAssignRolesAsync(
			this._DbContext,
			RoleAssignmentActor.InTenant(args.ActorUserId, args.TenantId),
			invitation.RoleIds,
			cancellationToken
		)) {
			return new TenantInvitationActionResult.Forbidden();
		}

		var outcome = await this._RevokeAsync(invitation, refuseExpired: true, cancellationToken);

		return outcome switch {
			InvitationRevokeOutcome.Revoked => new TenantInvitationActionResult.Success(),
			InvitationRevokeOutcome.AlreadyAccepted =>
				new TenantInvitationActionResult.NotPending(InvitationNotPendingReason.Accepted),
			InvitationRevokeOutcome.AlreadyRevoked =>
				new TenantInvitationActionResult.NotPending(InvitationNotPendingReason.Revoked),
			InvitationRevokeOutcome.Expired =>
				new TenantInvitationActionResult.NotPending(InvitationNotPendingReason.Expired),
			InvitationRevokeOutcome.NotFound => new TenantInvitationActionResult.NotFound(),
			_ => throw new ArgumentOutOfRangeException(nameof(outcome), outcome, "Unhandled revoke outcome")
		};
	}

	private async Task<RevokeInvitationForStaffResult> _RevokeInvitationInternalAsync(
		Invitation? invitation,
		CancellationToken cancellationToken
	) {
		var outcome = await this._RevokeAsync(invitation, refuseExpired: false, cancellationToken);

		return outcome switch {
			InvitationRevokeOutcome.NotFound => new RevokeInvitationForStaffResult.NotFound(),
			InvitationRevokeOutcome.AlreadyAccepted => new RevokeInvitationForStaffResult.AlreadyAccepted(),
			InvitationRevokeOutcome.Revoked
				or InvitationRevokeOutcome.AlreadyRevoked
				or InvitationRevokeOutcome.Expired => new RevokeInvitationForStaffResult.Success(),
			_ => throw new ArgumentOutOfRangeException(nameof(outcome), outcome, "Unhandled revoke outcome")
		};
	}

	// The one revoke: the entity rule decides what is found, one conditional UPDATE does the
	// write. Synchronous outbox cancellation retired (design §5.4): the email job's send-time
	// locked eligibility recheck is the authoritative gate for a revoked invitation.
	private async Task<InvitationRevokeOutcome> _RevokeAsync(
		Invitation? invitation,
		bool refuseExpired,
		CancellationToken cancellationToken
	) {
		if (invitation is null) {
			return InvitationRevokeOutcome.NotFound;
		}

		var found = this._Classify(invitation, refuseExpired);
		if (found is not null) {
			return found.Value;
		}

		var invitationId = invitation.GetRequiredId();
		var revoked = await InvitationStatusTransitions.RevokePendingAsync(
			this._DbContext, [invitationId], DateTime.UtcNow, cancellationToken
		);
		if (revoked == 1) {
			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation("Revoked invitation {InvitationId}", invitationId);
			}
			return InvitationRevokeOutcome.Revoked;
		}

		// An accept (or another revoke) won between the read and the write.
		var status = await this._DbContext.Invitation
			.AsNoTracking()
			.Where(inv => inv.Id == invitationId)
			.Select(inv => (InvitationStatus?)inv.Status)
			.FirstOrDefaultAsync(cancellationToken);
		return status == InvitationStatus.Accepted
			? InvitationRevokeOutcome.AlreadyAccepted
			: InvitationRevokeOutcome.AlreadyRevoked;
	}

	// What the entity rule says about the invitation as read; null means "revoke it".
	private InvitationRevokeOutcome? _Classify(Invitation invitation, bool refuseExpired) {
		var reason = invitation.GetNotPendingReason(DateTime.UtcNow);
		if (reason == InvitationNotPendingReason.Accepted && this._Logger.IsEnabled(LogLevel.Warning)) {
			this._Logger.LogWarning(
				"Attempt to revoke accepted invitation {InvitationId} blocked",
				invitation.GetRequiredId()
			);
		}

		return reason switch {
			InvitationNotPendingReason.Accepted => InvitationRevokeOutcome.AlreadyAccepted,
			InvitationNotPendingReason.Revoked => InvitationRevokeOutcome.AlreadyRevoked,
			InvitationNotPendingReason.Expired when refuseExpired => InvitationRevokeOutcome.Expired,
			_ => null
		};
	}
}
