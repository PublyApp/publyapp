using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

/// <summary>
/// Tenant self-service invitation list. Same pipeline as the staff view, scoped
/// to the authenticated tenant, and pending-only when no status is requested.
/// </summary>
public sealed class FindInvitationsForTenant {
	private static readonly IReadOnlySet<InvitationEffectiveStatus> _PendingOnly =
		new HashSet<InvitationEffectiveStatus> { InvitationEffectiveStatus.Pending };

	public static async Task<
		Results<
			Ok<FindInvitationsForTenantAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] FindInvitationsForTenantAsStaffQuery query,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationQueryService invitationQueryService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		return await FindTenantInvitationsList.FindAsync(
			tenantId,
			query,
			invitationQueryService,
			FindInvitationsForTenant._PendingOnly,
			cancellationToken
		);
	}
}
