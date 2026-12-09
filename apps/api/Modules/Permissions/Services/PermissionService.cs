using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Permissions.Services;

public interface IPermissionService {
	Task<HashSet<string>> GetPermissionsAsync(Guid userId);
	Task<HashSet<string>> GetTenantPermissionsAsync(Guid userId, Guid tenantId);
	Task<HashSet<string>> GetPermissionsForRolesAsync(List<Guid> roleIds);
}

[Service(ServiceLifetime.Scoped)]
public class PermissionService : IPermissionService {
	/// <summary>
	/// Sentinel placed in an EFFECTIVE permission set for a holder of the scope's
	/// full-access system role. It is never persisted: the full-access role has
	/// no <c>role_permissions</c> rows, which keeps "has every right" in one place.
	/// </summary>
	public const string WildcardPermission = "*";

	private readonly AppDbContext _Context;

	public PermissionService(AppDbContext context) {
		this._Context = context;
	}

	/// <summary>
	/// Gets staff permissions for a user (from staff roles)
	/// </summary>
	public async Task<HashSet<string>> GetPermissionsAsync(Guid userId) {
		if (await this._HasFullAccessRoleAsync(userId, tenantId: null, projectId: null, staffScope: true)) {
			return [PermissionService.WildcardPermission];
		}

		// Important: respect soft-deletes on user/account entities. Junction rows are hard
		// deleted when unassigned, so row existence is the active membership state.
		// JUSTIFIED cross-tenant: staff roles carry no tenant, so the staff actor's own roles
		// must stay visible on a context scoped to a tenant by a staff route.
		return await this._LiveRolePermissions(PermissionScope.Staff)
			.Join(
				this._Context.Set<UserAccountRole>().IgnoreQueryFilters([AppDbContext.TenantFilterName]),
				pp => pp.RoleId,
				uap => uap.RoleId,
				(pp, uap) => new { pp.PermissionKey, uap.UserAccountId }
			)
			.Join(
				this._Context.Set<UserAccount>()
					.Where(ua =>
						!ua.IsDeleted
						&& ua.Scope == AccountScope.Staff
						&& ua.Status != AccountStatus.Suspended
					),
				joined => joined.UserAccountId,
				ua => ua.Id,
				(joined, ua) => new { joined.PermissionKey, ua.UserId }
			)
			.Where(x => x.UserId == userId)
			.Select(x => x.PermissionKey)
			.Distinct()
			.ToHashSetAsync();
	}

	/// <summary>
	/// Gets tenant permissions for a user in a specific tenant
	/// </summary>
	public async Task<HashSet<string>> GetTenantPermissionsAsync(Guid userId, Guid tenantId) {
		if (await this._HasFullAccessRoleAsync(userId, tenantId, projectId: null)) {
			return [PermissionService.WildcardPermission];
		}

		// Tenant-scoped auth uses the same row-existence contract as staff auth.
		return await this._LiveRolePermissions(PermissionScope.Tenant)
			.Join(this._Context.Set<UserAccountRole>(),
				pp => pp.RoleId,
				uap => uap.RoleId,
				(pp, uap) => new { pp.PermissionKey, uap.UserAccountId })
			.Join(this._Context.Set<UserAccount>().Where(ua => !ua.IsDeleted && ua.Status != AccountStatus.Suspended),
				joined => joined.UserAccountId,
				ua => ua.Id,
				(joined, ua) => new { joined.PermissionKey, ua.UserId, ua.TenantId, ua.Scope })
			// Kept: TenantId here is UserAccount.TenantId (UserAccount is not tenant-filtered), joined to UserAccountRole.
			.Where(x => x.UserId == userId && x.TenantId == tenantId && x.Scope == AccountScope.Tenant)
			.Select(x => x.PermissionKey)
			.Distinct()
			.ToHashSetAsync();
	}

	/// <summary>
	/// Gets project permissions for a user in a specific project
	/// </summary>
	public async Task<HashSet<string>> GetProjectPermissionsAsync(Guid userId, Guid tenantId, Guid projectId) {
		// Project permissions still travel through role membership, so the two junction
		// tables remain the only active-state filters before account scope checks.
		return await this._LiveRolePermissions(PermissionScope.Project)
			.Join(this._Context.Set<UserAccountRole>(),
				pp => pp.RoleId,
				uap => uap.RoleId,
				(pp, uap) => new { pp.PermissionKey, uap.UserAccountId })
			.Join(this._Context.Set<UserAccount>().Where(ua => !ua.IsDeleted && ua.Status != AccountStatus.Suspended),
				joined => joined.UserAccountId,
				ua => ua.Id,
				(joined, ua) => new { joined.PermissionKey, ua.UserId, ua.TenantId, ua.ProjectId, ua.Scope })
			// Kept: TenantId here is UserAccount.TenantId (UserAccount is not tenant-filtered), joined to UserAccountRole.
			.Where(x => x.UserId == userId && x.TenantId == tenantId && x.ProjectId == projectId && x.Scope == AccountScope.Project)
			.Select(x => x.PermissionKey)
			.Distinct()
			.ToHashSetAsync();
	}

	/// <summary>
	/// Gets permissions for specific role IDs (backward compatibility with existing filter)
	/// </summary>
	public async Task<HashSet<string>> GetPermissionsForRolesAsync(List<Guid> roleIds) {
		var hasFullAccessRole = await this._Context.Set<Role>()
			.Where(p => p.Id != null && roleIds.Contains(p.Id.Value) && p.IsFullAccess && !p.IsDeleted)
			.AnyAsync();
		if (hasFullAccessRole) {
			return [PermissionService.WildcardPermission];
		}

		// A missing RolePermission row is the only revoked state for a role permission.
		return await this._LiveRolePermissions()
			.Where(pp => roleIds.Contains(pp.RoleId))
			.Select(pp => pp.PermissionKey)
			.Distinct()
			.ToHashSetAsync();
	}

	/// <summary>
	/// The one query block every effective-permission read starts from (Specification as a
	/// shared query): a role-permission row counts only while its catalogue permission is
	/// live, and, when a scope is given, belongs to that scope. A soft-deleted permission
	/// keeps its role_permissions rows, so without this check it would still grant access.
	/// </summary>
	private IQueryable<RolePermission> _LiveRolePermissions(PermissionScope? scope = null) {
		var query = this._Context.Set<RolePermission>().Where(pp => !pp.Permission.IsDeleted);
		return scope is null ? query : query.Where(pp => pp.Permission.Scope == scope);
	}

	private async Task<bool> _HasFullAccessRoleAsync(
		Guid userId,
		Guid? tenantId,
		Guid? projectId,
		bool staffScope = false
	) {
		// Same liveness contract as every effective-permission read: the junction row means
		// "assigned", while the account and role must be live and the account active.
		var query =
			// JUSTIFIED cross-tenant: staff full-access roles carry no tenant, and the account
			// scope/tenant is narrowed explicitly below.
			from uap in this._Context.Set<UserAccountRole>().IgnoreQueryFilters([AppDbContext.TenantFilterName])
			join ua in this._Context.Set<UserAccount>() on uap.UserAccountId equals ua.Id
			join p in this._Context.Set<Role>() on uap.RoleId equals p.Id
			where ua.UserId == userId
				&& !ua.IsDeleted
				&& ua.Status != AccountStatus.Suspended
				&& !p.IsDeleted
				&& p.IsFullAccess
			select new { ua.TenantId, ua.ProjectId, ua.Scope };

		if (staffScope) {
			query = query.Where(x => x.Scope == AccountScope.Staff);
		} else if (tenantId is not null && projectId is null) {
			query = query.Where(x => x.Scope == AccountScope.Tenant && x.TenantId == tenantId);
		} else if (tenantId is not null && projectId is not null) {
			query = query.Where(x =>
				x.Scope == AccountScope.Project
				&& x.TenantId == tenantId
				&& x.ProjectId == projectId
			);
		}

		return await query.AnyAsync();
	}
}
