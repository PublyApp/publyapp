using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Jobs;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>
/// Actions a tenant member takes on a pending invitation of their own tenant. One entry per
/// action; each applies the same <see cref="Invitation.GetNotPendingReason"/> rule.
/// </summary>
public interface ITenantInvitationActionService {
	Task<TenantInvitationActionResult> RevokeAsync(
		Guid tenantId,
		Guid invitationId,
		CancellationToken cancellationToken = default);

	Task<TenantInvitationActionResult> ResendAsync(
		Guid tenantId,
		Guid invitationId,
		CancellationToken cancellationToken = default);
}

public abstract record TenantInvitationActionResult {
	public sealed record Success : TenantInvitationActionResult;

	/// <summary>Unknown id, or an invitation of another tenant (never told apart).</summary>
	public sealed record NotFound : TenantInvitationActionResult;

	public sealed record NotPending(InvitationNotPendingReason Reason) : TenantInvitationActionResult;
}

[Service(ServiceLifetime.Scoped)]
public sealed class TenantInvitationActionService : ITenantInvitationActionService {
	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;

	public TenantInvitationActionService(AppDbContext dbContext, IJobEnqueuer jobEnqueuer) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
	}

	public async Task<TenantInvitationActionResult> RevokeAsync(
		Guid tenantId,
		Guid invitationId,
		CancellationToken cancellationToken = default
	) {
		var invitation = await this._FindAsync(tenantId, invitationId, cancellationToken);
		var refusal = TenantInvitationActionService._Refuse(invitation);
		if (refusal is not null || invitation is null) {
			return refusal ?? new TenantInvitationActionResult.NotFound();
		}

		invitation.Revoke(DateTime.UtcNow);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new TenantInvitationActionResult.Success();
	}

	// Resending is an explicit action: it re-sends the same invitation (same token, same
	// expiry — like the staff resend) and each call enqueues one more e-mail.
	public async Task<TenantInvitationActionResult> ResendAsync(
		Guid tenantId,
		Guid invitationId,
		CancellationToken cancellationToken = default
	) {
		var invitation = await this._FindAsync(tenantId, invitationId, cancellationToken);
		var refusal = TenantInvitationActionService._Refuse(invitation);
		if (refusal is not null || invitation is null) {
			return refusal ?? new TenantInvitationActionResult.NotFound();
		}

		await this._JobEnqueuer.EnqueueAsync(
			InvitationEmailJobs.TenantInvitationV1,
			new TenantInvitationEmailPayload { InvitationId = invitation.GetRequiredId() },
			cancellationToken: cancellationToken
		);

		return new TenantInvitationActionResult.Success();
	}

	private async Task<Invitation?> _FindAsync(
		Guid tenantId,
		Guid invitationId,
		CancellationToken cancellationToken
	) {
		return await this._DbContext.Invitation
			.Where(candidate =>
				candidate.Id == invitationId
				&& candidate.Scope == InvitationScope.Tenant
				&& candidate.TenantId == tenantId
			)
			.FirstOrDefaultAsync(cancellationToken);
	}

	private static TenantInvitationActionResult? _Refuse(Invitation? invitation) {
		if (invitation is null) {
			return new TenantInvitationActionResult.NotFound();
		}

		var reason = invitation.GetNotPendingReason(DateTime.UtcNow);
		return reason is null ? null : new TenantInvitationActionResult.NotPending(reason.Value);
	}
}
