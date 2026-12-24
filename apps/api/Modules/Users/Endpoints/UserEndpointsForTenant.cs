using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Users.Handlers;
using PublyApp.Api.Modules.Users.Handlers.Staff;
using PublyApp.Api.Modules.Users.Handlers.Tenant;

namespace PublyApp.Api.Modules.Users.Endpoints;

public static class UserEndpointsForTenant {
	public static IEndpointRouteBuilder MapUserEndpointsForTenant(
		this IEndpointRouteBuilder routes
	) {
		var group = routes.MapGroup(Routes.Users.ForTenant.Root)
			.RequireRateLimiting(
				ApiRateLimitPolicies.AuthenticatedDefault
			)
			.WithTags("Users");

		group.MapGet(
				Routes.Users.ForTenant.Find,
				FindTenantUsersForTenant.Handle
			)
			.WithName("FindTenantUsersForTenant")
			.RequireRateLimiting(ApiRateLimitPolicies.HeavySearchList)
			.WithSummary("Find the members of the current tenant")
			.WithReqQueryValidation<FindTenantUsersAsStaffQuery>()
			.WithTenantPermission([AppPermissions.Tenant.Members.VIEW]);

		group.MapPost(
				Routes.Users.ForTenant.Invite,
				InviteTenantUserForTenant.Handle
			)
			.WithName("InviteTenantUserForTenant")
			.RequireRateLimiting(ApiRateLimitPolicies.TenantEmailOperation)
			.WithSummary("Invite a person into the current tenant")
			.WithReqBodyValidation<CreateInvitationForTenantAsStaffBody>()
			.WithTenantPermission([AppPermissions.Tenant.Invitations.CREATE]);

		group.MapPost(
				Routes.Users.ForTenant.Suspend,
				SuspendTenantUserForTenant.Handle
			)
			.WithName("SuspendTenantUserForTenant")
			.WithSummary("Suspend a member of the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Members.SUSPEND]);

		group.MapPost(
				Routes.Users.ForTenant.Reactivate,
				ReactivateTenantUserForTenant.Handle
			)
			.WithName("ReactivateTenantUserForTenant")
			.WithSummary("Reactivate a suspended member of the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Members.SUSPEND]);

		group.MapDelete(
				Routes.Users.ForTenant.Delete,
				RemoveTenantUserForTenant.Handle
			)
			.WithName("RemoveTenantUserForTenant")
			.WithSummary("Remove a member from the current tenant")
			.WithTenantPermission([AppPermissions.Tenant.Members.REMOVE]);

		// Both gates, as the catalog says: members.manage "role assignment requires
		// roles.assign_members". The route changes roles only, never member statuses.
		group.MapPut(
				Routes.Users.ForTenant.Roles,
				ReplaceTenantUserRolesForTenant.Handle
			)
			.WithName("ReplaceTenantUserRolesForTenant")
			.WithSummary("Replace the roles of a member of the current tenant")
			.WithReqBodyValidation<ReplaceTenantUserRolesBody>()
			.WithTenantPermission([
				AppPermissions.Tenant.Members.MANAGE,
				AppPermissions.Tenant.Roles.ASSIGN_MEMBERS,
			]);

		return routes;
	}
}
