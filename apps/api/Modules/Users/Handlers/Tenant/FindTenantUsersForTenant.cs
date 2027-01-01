using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// Tenant self-service roster. The tenant id comes from the authenticated
/// request context (membership-verified by the tenant auth filter), never from
/// the client; the row shape, query and validator are the staff ones.
/// </summary>
public sealed class FindTenantUsersForTenant {
	public static async Task<
		Results<
			Ok<FindTenantUsersAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[AsParameters] FindTenantUsersAsStaffQuery query,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantUserQueryService userService,
		[FromServices] ITenantMemberViewerRights viewerRights,
		CancellationToken cancellationToken
	) {
		var tenantId = authContext.GetRequiredTenantId();

		return await FindTenantUsersList.FindAsync(
			tenantId,
			query,
			userService,
			RoleAssignmentActor.InTenant(authContext.GetRequiredTenantAccount().UserId, tenantId),
			viewerRights,
			withCanBeEdited: false,
			cancellationToken
		);
	}
}
