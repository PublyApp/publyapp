using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;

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
		[FromServices] IInvitationViewerRights viewerRights,
		CancellationToken cancellationToken
	) {
		var tenantId = authContext.GetRequiredTenantId();

		return await FindTenantInvitationsList.FindAsync(
			tenantId,
			query,
			invitationQueryService,
			FindInvitationsForTenant._PendingOnly,
			items => viewerRights.FillAsync(
				RoleAssignmentActor.InTenant(authContext.GetRequiredTenantAccount().UserId, tenantId), items, withSend: true, cancellationToken
			),
			cancellationToken
		);
	}
}
