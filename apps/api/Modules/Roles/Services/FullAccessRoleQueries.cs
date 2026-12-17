using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// Read-side helpers for the full-access system role. "Admin" no longer exists as an
/// account flag: an account is full-access exactly when it holds the scope's
/// <see cref="Role.IsFullAccess"/> role. Keeping the predicate here stops the
/// invariant from being re-derived (and drifting) in every caller.
/// </summary>
public static class FullAccessRoleQueries {
	public static IQueryable<Role> FullAccessRoles(AppDbContext dbContext) {
		return dbContext.Role.Where(p => p.IsFullAccess && !p.IsDeleted);
	}

	public static IQueryable<UserAccountRole> FullAccessAssignments(AppDbContext dbContext) {
		// JUSTIFIED cross-tenant: staff full-access roles carry no tenant, and every caller
		// narrows by account (scope/tenant) itself, so a tenant-scoped context (a staff route
		// for one tenant) must not hide a staff actor's own role.
		// WARNING: composing a tenant-filtered entity (Post, Project, ...) into a query built on this
		// would silently lose its filter too, because the tenant filter is off for the whole query.
		return dbContext.UserAccountRole
			.IgnoreQueryFilters([AppDbContext.TenantFilterName])
			.Where(uap => !uap.Role.IsDeleted && uap.Role.IsFullAccess);
	}

	public static async Task<bool> IsFullAccessAccountAsync(
		AppDbContext dbContext,
		Guid userAccountId,
		CancellationToken cancellationToken = default
	) {
		return await FullAccessRoleQueries.FullAccessAssignments(dbContext)
			.AnyAsync(uap => uap.UserAccountId == userAccountId, cancellationToken);
	}

	public static async Task<bool> IsFullAccessUserAsync(
		AppDbContext dbContext,
		Guid userId,
		Guid? tenantId,
		CancellationToken cancellationToken = default
	) {
		var accounts = dbContext.UserAccount
			.Where(ua => ua.UserId == userId
				&& !ua.IsDeleted
				&& ua.Status != AccountStatus.Suspended);

		accounts = tenantId is null
			? accounts.Where(ua => ua.Scope == AccountScope.Staff)
			: accounts.Where(UserAccount.IsLiveTenantMembership).Where(ua => ua.TenantId == tenantId);

		return await (
			from ua in accounts
			join uap in FullAccessRoleQueries.FullAccessAssignments(dbContext)
				on ua.Id equals uap.UserAccountId
			select ua.Id
		).AnyAsync(cancellationToken);
	}

	/// <summary>
	/// Active = the account, its user and its full-access role are live and neither the
	/// account nor the user is suspended. This is the definition the last-admin invariant
	/// protects; suspended holders still count for display-only owner counts.
	/// </summary>
	public static IQueryable<UserAccount> ActiveTenantFullAccessAccounts(
		AppDbContext dbContext,
		Guid tenantId
	) {
		return (
			from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
			join uap in FullAccessRoleQueries.FullAccessAssignments(dbContext)
				on ua.Id equals uap.UserAccountId
			where ua.TenantId == tenantId
				&& ua.Status != AccountStatus.Suspended
				&& !ua.User.IsDeleted
				&& ua.User.Status != UserStatus.Suspended
			select ua
		).Distinct();
	}

	public static IQueryable<UserAccount> ActiveStaffFullAccessAccounts(AppDbContext dbContext) {
		return (
			from ua in dbContext.UserAccount
			join uap in FullAccessRoleQueries.FullAccessAssignments(dbContext)
				on ua.Id equals uap.UserAccountId
			where ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
				&& ua.Status != AccountStatus.Suspended
				&& !ua.User.IsDeleted
				&& ua.User.Status != UserStatus.Suspended
			select ua
		).Distinct();
	}

	public static Task<int> CountActiveTenantFullAccessAsync(
		AppDbContext dbContext,
		Guid tenantId,
		CancellationToken cancellationToken = default
	) {
		return FullAccessRoleQueries.ActiveTenantFullAccessAccounts(dbContext, tenantId)
			.CountAsync(cancellationToken);
	}

	/// <summary>
	/// Would taking full access from <paramref name="member"/> leave the tenant with no active
	/// holder? Only an active member can be that last holder. Call it under the tenant row lock
	/// (<c>TenantMembershipLockOrder</c> step 2), so the count includes concurrent demotions.
	/// </summary>
	public static async Task<bool> IsLastActiveTenantHolderAsync(
		AppDbContext dbContext,
		Guid tenantId,
		UserAccount member,
		CancellationToken cancellationToken = default
	) {
		var memberUser = await dbContext.User
			.AsNoTracking()
			.SingleOrDefaultAsync(u => u.Id == member.UserId, cancellationToken);

		return memberUser is not null
			&& member.IsUsableFor(memberUser)
			&& await FullAccessRoleQueries.CountActiveTenantFullAccessAsync(
				dbContext,
				tenantId,
				cancellationToken
			) <= 1;
	}

	public static Task<int> CountActiveStaffFullAccessAsync(
		AppDbContext dbContext,
		CancellationToken cancellationToken = default
	) {
		return FullAccessRoleQueries.ActiveStaffFullAccessAccounts(dbContext)
			.CountAsync(cancellationToken);
	}
}
