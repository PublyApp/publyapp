using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Jobs;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Services;

/// <summary>
/// Resends the e-mail of a pending invitation of the caller's tenant. Revoking has no
/// tenant-specific code: it is <see cref="IInvitationRevokeService"/>.
/// </summary>
public interface ITenantInvitationResendService {
	Task<TenantInvitationActionResult> ResendAsync(
		TenantInvitationActionArgs args,
		CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public sealed class TenantInvitationResendService : ITenantInvitationResendService {
	private readonly AppDbContext _DbContext;
	private readonly IJobEnqueuer _JobEnqueuer;

	public TenantInvitationResendService(AppDbContext dbContext, IJobEnqueuer jobEnqueuer) {
		this._DbContext = dbContext;
		this._JobEnqueuer = jobEnqueuer;
	}

	// Resending is an explicit action: it re-sends the same invitation (same token, same
	// expiry — like the staff resend) and each call enqueues one more e-mail. The job
	// rechecks eligibility under a row lock at send time, so a racing revoke is never mailed.
	public async Task<TenantInvitationActionResult> ResendAsync(
		TenantInvitationActionArgs args,
		CancellationToken cancellationToken = default
	) {
		var invitation = await this._DbContext.Invitation
			.AsNoTracking()
			.Include(candidate => candidate.InvitationRoles)
			.Where(Invitation.OfTenant(args.TenantId, args.InvitationId))
			.FirstOrDefaultAsync(cancellationToken);

		if (invitation is null) {
			return new TenantInvitationActionResult.NotFound();
		}

		// Re-mailing the link of a full-access invitation is as privileged as issuing it.
		if (!await RoleAssignmentQueries.CanAssignRolesAsync(
			this._DbContext,
			RoleAssignmentActor.InTenant(args.ActorUserId, args.TenantId),
			invitation.RoleIds,
			cancellationToken
		)) {
			return new TenantInvitationActionResult.Forbidden();
		}

		var reason = invitation.GetNotPendingReason(DateTime.UtcNow);
		if (reason is not null) {
			return new TenantInvitationActionResult.NotPending(reason.Value);
		}

		await this._JobEnqueuer.EnqueueAsync(
			InvitationEmailJobs.TenantInvitationV1,
			new TenantInvitationEmailPayload { InvitationId = invitation.GetRequiredId() },
			cancellationToken: cancellationToken
		);

		return new TenantInvitationActionResult.Success();
	}
}
