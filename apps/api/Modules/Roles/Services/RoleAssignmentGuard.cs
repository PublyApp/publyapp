using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The only place that answers "may this actor hand out the full-access role?".
/// The role is a normal <see cref="Entities.Role"/> row with
/// <see cref="Entities.Role.IsFullAccess"/> set, so an assignment endpoint that only
/// checked its route permission could otherwise let a non-full-access staff member grant
/// themselves (or anybody else) every right. Every assignment surface MUST call this.
/// </summary>
public interface IRoleAssignmentGuard {
	/// <summary>Staff scope: is the actor a full-access staff member?</summary>
	Task<bool> ActorHasFullAccessAsync(Guid actorUserId, CancellationToken cancellationToken = default);

	/// <summary>Staff scope: may the actor hand out these roles?</summary>
	Task<bool> CanAssignRolesAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	);

	/// <summary>Is the actor full access in the scope it acts in (staff, or one tenant)?</summary>
	Task<bool> ActorHasFullAccessAsync(
		RoleAssignmentActor actor,
		CancellationToken cancellationToken = default
	);

	/// <summary>May the actor hand out these roles from the scope it acts in?</summary>
	Task<bool> CanAssignRolesAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	);
}

/// <summary>
/// Who hands out roles, and from which scope. <see cref="TenantId"/> null means the actor acts
/// as STAFF; otherwise it acts inside that tenant, and only full access held IN that tenant
/// counts (full access in another tenant, or as staff, does not).
/// </summary>
public readonly record struct RoleAssignmentActor(Guid UserId, Guid? TenantId) {
	public static RoleAssignmentActor Staff(Guid userId) {
		return new RoleAssignmentActor(userId, null);
	}

	public static RoleAssignmentActor InTenant(Guid userId, Guid tenantId) {
		return new RoleAssignmentActor(userId, tenantId);
	}
}

[Service(ServiceLifetime.Scoped)]
public sealed class RoleAssignmentGuard : IRoleAssignmentGuard {
	private readonly AppDbContext _DbContext;

	public RoleAssignmentGuard(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public Task<bool> ActorHasFullAccessAsync(
		Guid actorUserId,
		CancellationToken cancellationToken = default
	) {
		return this.ActorHasFullAccessAsync(
			RoleAssignmentActor.Staff(actorUserId),
			cancellationToken
		);
	}

	public Task<bool> CanAssignRolesAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		return this.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(actorUserId),
			roleIds,
			cancellationToken
		);
	}

	public async Task<bool> ActorHasFullAccessAsync(
		RoleAssignmentActor actor,
		CancellationToken cancellationToken = default
	) {
		// Reading the role graph here (instead of the permission service) keeps this a
		// domain service with no other domain service injected. The query already knows
		// both scopes: null tenant = staff accounts, a tenant id = live memberships of it.
		return await FullAccessRoleQueries.IsFullAccessUserAsync(
			this._DbContext,
			actor.UserId,
			actor.TenantId,
			cancellationToken
		);
	}

	public async Task<bool> CanAssignRolesAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		if (roleIds.Count == 0) {
			return true;
		}

		var ids = roleIds.Distinct().ToList();
		var assignsFullAccess = await this._DbContext.Role
			.AnyAsync(p =>
				p.Id != null
				&& ids.Contains(p.Id.Value)
				&& p.IsFullAccess
				&& !p.IsDeleted,
				cancellationToken);

		if (!assignsFullAccess) {
			return true;
		}

		return await this.ActorHasFullAccessAsync(actor, cancellationToken);
	}
}
