using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Roles.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>Why an actor may not give a set of roles (or <see cref="Allowed"/>).</summary>
public enum RoleGrantVerdict {
	Allowed,
	FullAccessReserved,
	PermissionsNotHeld
}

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

	/// <summary>
	/// May the actor GIVE these roles? Everything <see cref="CanAssignRolesAsync"/> checks, plus,
	/// for a tenant member: every permission of every role given must be in the actor's own
	/// EFFECTIVE permissions of that tenant (a full-access actor holds all). Pass only the roles
	/// ADDED: keeping a role the target already holds is not giving it. A staff actor is trusted
	/// by its staff permissions, so it only gets the full-access check. Not for cancelling an
	/// invitation, which gives nothing.
	/// </summary>
	public static async Task<RoleGrantVerdict> CheckGrantAsync(
		AppDbContext dbContext,
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		if (!await RoleAssignmentQueries.CanAssignRolesAsync(dbContext, actor, roleIds, cancellationToken)) {
			return RoleGrantVerdict.FullAccessReserved;
		}
		if (actor.TenantId is not Guid tenantId || roleIds.Count == 0) {
			return RoleGrantVerdict.Allowed;
		}

		var needed = (await RoleAssignmentQueries._PermissionsByRoleAsync(
			dbContext, tenantId, roleIds, cancellationToken
		)).Values.SelectMany(keys => keys).Distinct().ToList();
		if (needed.Count == 0) {
			return RoleGrantVerdict.Allowed;
		}

		var held = await new PermissionService(dbContext).GetTenantPermissionsAsync(actor.UserId, tenantId);
		return RoleAssignmentQueries.MayGive(held, needed)
			? RoleGrantVerdict.Allowed
			: RoleGrantVerdict.PermissionsNotHeld;
	}

	/// <summary>
	/// Of these roles of the actor's tenant, the ones the actor may give, judged one by one by the
	/// same rule as <see cref="CheckGrantAsync"/>: the full-access role needs a full-access
	/// actor, any other role needs all its permissions held. Four queries for a non-Owner (three for an Owner), whatever the count: the roles' permissions, the full-access roles, and the actor's permissions (full-access check, then the list).
	/// </summary>
	public static async Task<HashSet<Guid>> FindGivableRoleIdsAsync(
		AppDbContext dbContext,
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		if (actor.TenantId is not Guid tenantId) {
			throw new InvalidOperationException("Only a tenant member gives roles by held permissions");
		}
		var needed = await RoleAssignmentQueries._PermissionsByRoleAsync(
			dbContext, tenantId, roleIds, cancellationToken
		);
		var fullAccessRoleIds = await FullAccessRoleQueries.FullAccessRoles(dbContext)
			.Where(r => r.Id != null && roleIds.Contains(r.Id.Value) && r.TenantId == tenantId)
			.Select(r => r.Id)
			.ToListAsync(cancellationToken);
		var held = await new PermissionService(dbContext).GetTenantPermissionsAsync(actor.UserId, tenantId);

		return roleIds.Where(id => fullAccessRoleIds.Contains((Guid?)id)
			? PermissionLogic.IsFullAccess(held)
			: RoleAssignmentQueries.MayGive(held, needed.GetValueOrDefault(id) ?? [])
		).ToHashSet();
	}

	/// <summary>
	/// The staff twin of <see cref="FindGivableRoleIdsAsync"/>: of these staff roles, the ones the
	/// staff actor may give, one by one by the same rule as handing them out (the full-access role
	/// needs full access, any other role needs every one of its permissions held). Three queries
	/// whatever the count.
	/// </summary>
	public static async Task<HashSet<Guid>> FindGivableStaffRoleIdsAsync(
		AppDbContext dbContext,
		Guid actorUserId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		var ids = roleIds.Distinct().ToList();
		var rows = await dbContext.RolePermission
			.Where(RolePermission.GrantsIn(PermissionScope.Staff))
			.Where(rp => ids.Contains(rp.RoleId) && !rp.Role.IsDeleted && rp.Role.Scope == RoleScope.Staff)
			.Select(rp => new { rp.RoleId, rp.PermissionKey })
			.ToListAsync(cancellationToken);
		var needed = rows.GroupBy(r => r.RoleId).ToDictionary(g => g.Key, g => g.Select(r => r.PermissionKey).ToList());
		var fullAccessRoleIds = await FullAccessRoleQueries.FullAccessRoles(dbContext)
			.Where(r => r.Id != null && ids.Contains(r.Id.Value) && r.Scope == RoleScope.Staff)
			.Select(r => r.Id)
			.ToListAsync(cancellationToken);
		var held = await new PermissionService(dbContext).GetPermissionsAsync(actorUserId);

		return ids.Where(id => fullAccessRoleIds.Contains((Guid?)id)
			? PermissionLogic.IsFullAccess(held)
			: RoleAssignmentQueries.MayGive(held, needed.GetValueOrDefault(id) ?? [])
		).ToHashSet();
	}

	// Live roles of this tenant only: another tenant's role stays "not found" for the caller.
	private static async Task<Dictionary<Guid, List<string>>> _PermissionsByRoleAsync(
		AppDbContext dbContext,
		Guid tenantId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken
	) {
		var ids = roleIds.Distinct().ToList();
		var rows = await dbContext.RolePermission
			.Where(RolePermission.GrantsIn(null))
			.Where(rp => ids.Contains(rp.RoleId) && !rp.Role.IsDeleted && rp.Role.TenantId == tenantId)
			.Select(rp => new { rp.RoleId, rp.PermissionKey })
			.ToListAsync(cancellationToken);
		return rows.GroupBy(r => r.RoleId).ToDictionary(g => g.Key, g => g.Select(r => r.PermissionKey).ToList());
	}

	/// <summary>
	/// The held-permissions rule for a staff actor: it may give these permission keys when it holds
	/// all of them (<see cref="MayGive"/>, over its staff permissions).
	/// </summary>
	public static async Task<bool> StaffHoldsPermissionsAsync(
		AppDbContext dbContext,
		Guid actorUserId,
		IReadOnlyCollection<string> permissionKeys
	) {
		if (permissionKeys.Count == 0) {
			return true;
		}

		var held = await new PermissionService(dbContext).GetPermissionsAsync(actorUserId);
		return RoleAssignmentQueries.MayGive(held, permissionKeys);
	}

	/// <summary>
	/// The same rule for giving staff ROLES: every permission of every staff role in the list
	/// must be held by the actor. Roles the receiving user already holds are not given again, so
	/// they are left out (<see cref="StaffRoleGrantArgs.ReceiverUserIds"/>). Other roles are ignored (the
	/// full-access role is <see cref="CanAssignRolesAsync"/>'s business).
	/// </summary>
	public static async Task<bool> StaffHoldsRolePermissionsAsync(
		AppDbContext dbContext,
		StaffRoleGrantArgs args,
		CancellationToken cancellationToken = default
	) {
		if (args.RoleIds.Count == 0) {
			return true;
		}

		var ids = args.RoleIds.Distinct().ToList();
		if (args.ReceiverUserIds is { Count: > 0 } receivers) {
			var receiverIds = receivers.Distinct().ToList();
			var heldByAll = await (
				from uar in dbContext.UserAccountRole
				join ua in dbContext.UserAccount on uar.UserAccountId equals ua.Id
				where receiverIds.Contains(ua.UserId) && !ua.IsDeleted && ids.Contains(uar.RoleId)
				group ua.UserId by uar.RoleId into holders
				where holders.Distinct().Count() == receiverIds.Count
				select holders.Key
			).ToListAsync(cancellationToken);
			ids.RemoveAll(heldByAll.Contains);
		}

		var needed = await dbContext.RolePermission
			.Where(RolePermission.GrantsIn(PermissionScope.Staff))
			.Where(rp => ids.Contains(rp.RoleId) && !rp.Role.IsDeleted && rp.Role.Scope == RoleScope.Staff)
			.Select(rp => rp.PermissionKey)
			.Distinct()
			.ToListAsync(cancellationToken);
		return await RoleAssignmentQueries.StaffHoldsPermissionsAsync(dbContext, args.StaffUserId, needed);
	}

	/// <summary>
	/// The one rule: the holder may give a role needing these permissions when they hold all
	/// of them, or full access (the single definition of that bypass is PermissionLogic).
	/// </summary>
	public static bool MayGive(HashSet<string> held, IReadOnlyCollection<string> needed) {
		return PermissionLogic.IsGranted(held, h => needed.All(h.Contains));
	}
}
