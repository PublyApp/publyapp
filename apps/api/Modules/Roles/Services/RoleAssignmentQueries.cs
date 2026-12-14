using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The single rule for "may this actor hand out these roles?", as plain queries so a
/// service that issues roles (for example an invitation) can apply it without injecting
/// another service. <see cref="IRoleAssignmentGuard"/> delegates here.
/// </summary>
public static class RoleAssignmentQueries {
	/// <summary>Is the actor full access in the scope it acts in (staff, or one tenant)?</summary>
	public static async Task<bool> ActorHasFullAccessAsync(
		AppDbContext dbContext,
		RoleAssignmentActor actor,
		CancellationToken cancellationToken = default
	) {
		// The query already knows both scopes: null tenant = staff accounts, a tenant id =
		// live memberships of that tenant.
		return await FullAccessRoleQueries.IsFullAccessUserAsync(
			dbContext,
			actor.UserId,
			actor.TenantId,
			cancellationToken
		);
	}

	/// <summary>May the actor hand out these roles from the scope it acts in?</summary>
	public static async Task<bool> CanAssignRolesAsync(
		AppDbContext dbContext,
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		if (roleIds.Count == 0) {
			return true;
		}

		var ids = roleIds.Distinct().ToList();
		var assignsFullAccess = await dbContext.Role
			.AnyAsync(p =>
				p.Id != null
				&& ids.Contains(p.Id.Value)
				&& p.IsFullAccess
				&& !p.IsDeleted,
				cancellationToken);

		if (!assignsFullAccess) {
			return true;
		}

		return await RoleAssignmentQueries.ActorHasFullAccessAsync(
			dbContext,
			actor,
			cancellationToken
		);
	}
}
