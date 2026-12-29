using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

/// <summary>
/// THE canonical lock order for tenant-membership mutations: everything that changes a tenant's
/// active-admin set or the <c>user_account_roles</c> junction.
/// </summary>
/// <remarks>
/// <para>
/// <b>Order: (1) <c>users</c> → (2) <c>tenants</c> → (3) <c>roles</c> →
/// (4) <c>user_accounts</c> → (5) <c>user_account_roles</c>.</b> A path takes only the steps
/// it needs, but never takes them out of this order, and always takes a parent before reading
/// the children it will act on. An <c>invitations</c> row is taken after tenants.
/// Within a step, rows are locked in a deterministic id order — for the junction, always
/// <c>(user_account_id, role_id)</c>, the same key for both the role axis and the account
/// axis, so cross-axis cleanups acquire shared rows in the same relative order and cannot
/// deadlock.
/// </para>
/// <para>
/// <b>Steps 1 and 2 use <c>FOR NO KEY UPDATE</c>.</b> Holders still exclude each other and every
/// update of the row, but not the <c>FOR KEY SHARE</c> of a foreign-key check. PostgreSQL takes
/// those checks at moments the code does not choose: an insert checks every parent, and a second
/// update of one row in a transaction checks its unchanged parents again (an acceptance writes
/// its invitation twice, so it checks the inviter while it holds the tenant). With
/// <c>FOR UPDATE</c> such a check would be a hidden step 1 taken after step 2. Steps 3 to 5 keep
/// <c>FOR UPDATE</c>: a role or account cleanup must wait for the links being inserted.
/// </para>
/// <para>
/// <b>Everything here requires READ COMMITTED.</b> The protocol is "block on a lock, then read
/// what the winner committed", and only READ COMMITTED takes a fresh snapshot per statement.
/// Under REPEATABLE READ/SERIALIZABLE the snapshot is frozen at the transaction's first
/// statement, and waiting on a row lock does not refresh it: a waiter would acquire the lock and
/// then still read a pre-lock view, silently missing rows the winner committed while it waited.
/// Do not raise the isolation level of a path that takes these locks.
/// </para>
/// <para>
/// <b>Why the liveness predicate travels inside the locking statement</b> (steps 3 and 4, the
/// <c>LockLive*</c> helpers). Under READ COMMITTED, when <c>SELECT … FOR UPDATE</c> blocks on a
/// row a concurrent writer is updating, PostgreSQL re-evaluates the <c>WHERE</c> clause against
/// the updated row version once that writer commits (EvalPlanQual). Carrying the full liveness
/// predicate (tenant + scope + <c>is_deleted</c>) into the locking statement therefore means a
/// parent that was soft-deleted while we waited yields <b>no row</b> — the caller reports
/// not-found instead of acting on a dead parent. Matching on <c>id</c> alone would return the
/// physical row and let the caller resurrect links under a deleted role or a removed
/// membership.
/// </para>
/// <para>
/// Writers that are themselves invalidating a parent lock it by id only
/// (<see cref="LockRoleRowsAsync"/> / <see cref="LockUserAccountRowsAsync"/>): re-validating
/// liveness against their own pending change would be self-defeating. They contend with readers
/// on the same physical row, which is what serializes the two sides.
/// </para>
/// <para>
/// <b>Step 1 — the user row — is the identity mutex, and it exists because a lock set
/// discovered before it is frozen is not a lock set.</b> Global suspension must guard every
/// tenant where the user is an active admin, so it derives its tenant set by enumerating that
/// user's memberships. Nothing about the tenant locks it then takes prevents a concurrent path
/// from <i>adding</i> a membership in a tenant that was not in the enumeration — that tenant
/// simply never contends, and no id-ordering can repair an incomplete set. So every path that
/// creates or restores a tenant membership <b>for an already-existing identity</b> takes that
/// user's row lock first, and global suspension holds it across enumerate-lock-guard-write. The
/// set is then frozen for the whole operation rather than merely fresh at one instant.
/// </para>
/// <para>
/// Paths that only <i>promote</i> an existing membership need no identity mutex: the tenant is
/// already in the enumeration, and adding an admin can only raise an active-admin count, never
/// strand a tenant at zero.
/// </para>
/// <para>
/// <b>Step 2 — the tenant row — is the tenant's active-admin mutex.</b> "A tenant keeps at least
/// one active admin" is a COUNT invariant over many rows, which no constraint can express and no
/// lock on the acted-upon account can protect: two transactions removing two different admins
/// touch disjoint rows, so nothing collides — classic write skew. Every path that may reduce a
/// tenant's active-admin set must therefore take that tenant's row lock before counting admins,
/// so the count it reads already includes whatever a concurrent admin-reducing path committed.
/// </para>
/// <para>
/// Paths that take this order (keep this list current):
/// <list type="bullet">
/// <item>
/// Roles → <c>TenantRoleAsStaffService.SetTenantRoleUserAsync</c> (unassign: tenant, role,
/// account)
/// </item>
/// <item>
/// Roles → <c>TenantRoleAsStaffService.AssignTenantRoleUsersAsync</c> (assign, one or many
/// members: role, accounts in id order, links)
/// </item>
/// <item>
/// Users → <c>TenantUserRoleOperations.ReplaceAsync</c> (actor user, tenant, roles, account,
/// links)
/// </item>
/// <item>
/// Roles → <c>TenantRoleAsStaffService.DeleteTenantRoleAsync</c> (role, links)
/// </item>
/// <item>
/// Roles → <c>TenantRoleAsStaffService.BulkDeleteTenantRolesAsync</c>
/// (roles, links)
/// </item>
/// <item>
/// Users → <c>TenantUserMembershipOperations.RemoveUserFromTenantAsync</c>
/// (tenant, account, links)
/// </item>
/// <item>
/// Users → <c>TenantUserMembershipOperations.SuspendTenantUserAsync</c> (tenant)
/// </item>
/// <item>
/// Users → <c>TenantUserMembershipOperations.BulkRemoveUsersFromTenantAsync</c>
/// (tenant, accounts, links)
/// </item>
/// <item>
/// Users → <c>TenantUserMembershipOperations.RemoveUserAccountRoleLinksAsync</c>
/// (account, links)
/// </item>
/// <item>
/// Users → <c>TenantUserMembershipService.UpdateTenantUserAsync</c> (user always, then tenant
/// only when demoting — it always writes both the users and user_accounts rows, so it must
/// hold users(U) before either its own SaveChanges locks user_accounts or it takes the tenant
/// lock)
/// </item>
/// <item>
/// Users → <c>TenantUserIdentityService.SuspendTenantUserIdentityForStaffAsync</c>
/// (user, then tenants)
/// </item>
/// <item>
/// Users → <c>TenantUserCompanyMembershipService.AssignTenantUserCompaniesForStaffAsync</c>
/// (user — it creates/restores a membership for an existing identity, so it reads the person's
/// accounts, staff included, after this lock — tenant, for the seat check <c>TenantSeats</c>,
/// default role, open invitations it replaces, account, links)
/// </item>
/// <item>
/// Invitations → <c>InvitationService.CreateTenantInvitationAsync</c> (tenant, for the seat check
/// <c>TenantSeats</c>: the last place goes to one request)
/// </item>
/// <item>
/// Invitations → <c>InvitationAcceptanceService.AcceptTenantInvitationForExistingUserAsync</c>
/// (user — it creates a membership for an existing identity — tenant, for the seat check,
/// invitation)
/// </item>
/// <item>
/// Invitations → <c>InvitationAcceptanceService.AcceptTenantInvitationAsync</c> (tenant, for the
/// seat check, invitation; the user it creates is new)
/// </item>
/// <item>
/// Users → <c>CreateStaffUserService.CreateStaffUserAsync</c> and Roles →
/// <c>StaffRoleAsStaffService.CreateStaffRoleAsync</c> (user, before checking that the person has no
/// tenant account: staff and tenant accounts are exclusive)
/// </item>
/// </list>
/// </para>
/// <para>
/// <c>InvitationAcceptanceService.AcceptTenantInvitationAsync</c> deliberately takes no identity
/// mutex: it creates the user inside its own transaction, so no concurrent operation can be
/// guarding that identity yet.
/// </para>
/// <para>
/// <b>A write is a lock.</b> When checking a path against this order, count the rows it
/// <i>writes</i>, not only the ones it locks explicitly: <c>SaveChanges</c> takes a row lock on
/// everything it updates, at the end, which is the easiest way to acquire a step out of order.
/// Demotion is the worked example — it takes no explicit user lock but always writes
/// <c>user.UpdatedAt</c>, so before this was corrected it held <c>tenants</c> and then wanted
/// <c>users</c>, deadlocking against global suspension in the opposite order.
/// </para>
/// <para>
/// Audit-log inserts take a foreign-key <c>FOR KEY SHARE</c> on the actor's <c>users</c> row,
/// at the end of the transaction. It conflicts only with <c>FOR UPDATE</c>, which no path here
/// takes on <c>users</c>.
/// </para>
/// </remarks>
internal static class TenantMembershipLockOrder {
	/// <summary>
	/// Step 1: the identity mutex. Take before enumerating an identity's tenant memberships on a
	/// path that guards them, and before creating or restoring a membership for an identity that
	/// already exists. Locks in a deterministic id order.
	/// </summary>
	internal static async Task LockUserIdentityRowsAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> userIds,
		CancellationToken cancellationToken
	) {
		await TenantMembershipLockOrder._LockRowsAsync(
			dbContext,
			userIds,
			orderedIds =>
				$"SELECT 1 FROM users WHERE id = ANY({orderedIds}) ORDER BY id FOR NO KEY UPDATE",
			cancellationToken
		);
	}

	/// <summary>
	/// Step 2: the tenant's active-admin mutex. Take before counting active admins on any path
	/// that may reduce that count. Locks in a deterministic id order so a path spanning several
	/// tenants cannot deadlock against another.
	/// </summary>
	internal static async Task LockTenantRowsAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> tenantIds,
		CancellationToken cancellationToken
	) {
		await TenantMembershipLockOrder._LockRowsAsync(
			dbContext,
			tenantIds,
			orderedIds =>
				$"SELECT 1 FROM tenants WHERE id = ANY({orderedIds}) ORDER BY id FOR NO KEY UPDATE",
			cancellationToken
		);
	}

	/// <summary>
	/// Step 3: lock the live tenant role and re-validate tenant, scope and soft-delete state
	/// in the same statement. Returns <c>null</c> when the role is not a live tenant role
	/// of <paramref name="tenantId"/> — including when a concurrent delete won the race.
	/// </summary>
	internal static async Task<Role?> LockLiveTenantRoleAsync(
		AppDbContext dbContext,
		Guid tenantId,
		Guid roleId,
		CancellationToken cancellationToken
	) {
		// ToListAsync (not FirstOrDefaultAsync) keeps EF from composing a LIMIT around the raw
		// SQL; the id predicate already bounds this to at most one row.
		var roles = await dbContext.Role
			.FromSql($"""
				SELECT * FROM roles
				WHERE id = {roleId}
					AND tenant_id = {tenantId}
					AND scope = {(int)RoleScope.Tenant}
					AND is_deleted = FALSE
				FOR UPDATE
				""")
			.ToListAsync(cancellationToken);

		return roles.FirstOrDefault();
	}

	/// <summary>
	/// Step 3 for several roles at once: locks the live tenant roles among
	/// <paramref name="roleIds"/> in id order (one statement, so two callers cannot lock the same
	/// roles in opposite orders) and returns them. A role missing from the result is not a live
	/// role of <paramref name="tenantId"/>.
	/// </summary>
	internal static async Task<List<Role>> LockLiveTenantRolesAsync(
		AppDbContext dbContext,
		Guid tenantId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken
	) {
		var ids = roleIds.Distinct().OrderBy(id => id).ToArray();

		return await dbContext.Role
			.FromSql($"""
				SELECT * FROM roles
				WHERE id = ANY({ids})
					AND tenant_id = {tenantId}
					AND scope = {(int)RoleScope.Tenant}
					AND is_deleted = FALSE
				ORDER BY id
				FOR UPDATE
				""")
			.ToListAsync(cancellationToken);
	}

	/// <summary>
	/// Step 4: lock the live tenant account and re-validate tenant, scope and soft-delete state
	/// in the same statement. Returns <c>null</c> when the account is not a live tenant-scope
	/// membership of <paramref name="tenantId"/> — including when a concurrent removal won the
	/// race. Suspended accounts are deliberately still returned: suspension is not removal, and
	/// staff-side management paths must keep working on suspended members.
	/// </summary>
	internal static async Task<UserAccount?> LockLiveTenantAccountAsync(
		AppDbContext dbContext,
		Guid tenantId,
		Guid userAccountId,
		CancellationToken cancellationToken
	) {
		var accounts = await dbContext.UserAccount
			.FromSql($"""
				SELECT * FROM user_accounts
				WHERE id = {userAccountId}
					AND tenant_id = {tenantId}
					AND scope = {(int)AccountScope.Tenant}
					AND is_deleted = FALSE
				FOR UPDATE
				""")
			.ToListAsync(cancellationToken);

		return accounts.FirstOrDefault();
	}

	/// <summary>
	/// Step 4 for several accounts at once: locks the live tenant-scope accounts among
	/// <paramref name="userAccountIds"/> in id order (one statement, so two callers cannot lock
	/// the same accounts in opposite orders) and returns them. An account missing from the
	/// result is not a live membership of <paramref name="tenantId"/>.
	/// </summary>
	internal static async Task<List<UserAccount>> LockLiveTenantAccountsAsync(
		AppDbContext dbContext,
		Guid tenantId,
		IReadOnlyCollection<Guid> userAccountIds,
		CancellationToken cancellationToken
	) {
		var ids = userAccountIds.Distinct().OrderBy(id => id).ToArray();

		return await dbContext.UserAccount
			.FromSql($"""
				SELECT * FROM user_accounts
				WHERE id = ANY({ids})
					AND tenant_id = {tenantId}
					AND scope = {(int)AccountScope.Tenant}
					AND is_deleted = FALSE
				ORDER BY id
				FOR UPDATE
				""")
			.ToListAsync(cancellationToken);
	}

	/// <summary>
	/// Step 3, writer side: lock role rows by id before enumerating their junction rows.
	/// </summary>
	internal static async Task LockRoleRowsAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken
	) {
		// LockRows sits above Sort in the plan, so rows are locked in the sorted order.
		await TenantMembershipLockOrder._LockRowsAsync(
			dbContext,
			roleIds,
			orderedIds =>
				$"SELECT 1 FROM roles WHERE id = ANY({orderedIds}) ORDER BY id FOR UPDATE",
			cancellationToken
		);
	}

	/// <summary>
	/// Step 4, writer side: lock account rows by id before enumerating their junction rows.
	/// </summary>
	internal static async Task LockUserAccountRowsAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> userAccountIds,
		CancellationToken cancellationToken
	) {
		await TenantMembershipLockOrder._LockRowsAsync(
			dbContext,
			userAccountIds,
			orderedIds =>
				$"SELECT 1 FROM user_accounts WHERE id = ANY({orderedIds}) ORDER BY id FOR UPDATE",
			cancellationToken
		);
	}

	/// <summary>
	/// Step 5, account axis: lock and materialize the junction rows of the given accounts in one
	/// statement. The returned rows are the survivors — a row a concurrent cleanup deleted while
	/// we waited is re-evaluated away rather than handed back, which is what stops EF issuing a
	/// tracked DELETE for a row that is already gone
	/// (<c>DbUpdateConcurrencyException</c> → rolled-back transaction → 500 for the loser).
	/// </summary>
	internal static async Task<List<UserAccountRole>>
		LockAndMaterializeLinksForAccountsAsync(
			AppDbContext dbContext,
			IReadOnlyCollection<Guid> userAccountIds,
			CancellationToken cancellationToken
		) {
		return await TenantMembershipLockOrder._LockAndMaterializeLinksAsync(
			dbContext,
			userAccountIds,
			ids =>
				$"""
				SELECT * FROM user_account_roles
				WHERE user_account_id = ANY({ids})
				ORDER BY user_account_id, role_id
				FOR UPDATE
				""",
			cancellationToken
		);
	}

	/// <summary>
	/// Step 5, role axis. Ordered by the same <c>(user_account_id, role_id)</c> key as the
	/// account axis: the two axes overlap on at most a shared subset, and because both walk that
	/// subset in the same order, neither can hold a shared row the other needs earlier.
	/// </summary>
	internal static async Task<List<UserAccountRole>>
		LockAndMaterializeLinksForRolesAsync(
			AppDbContext dbContext,
			IReadOnlyCollection<Guid> roleIds,
			CancellationToken cancellationToken
		) {
		return await TenantMembershipLockOrder._LockAndMaterializeLinksAsync(
			dbContext,
			roleIds,
			ids =>
				$"""
				SELECT * FROM user_account_roles
				WHERE role_id = ANY({ids})
				ORDER BY user_account_id, role_id
				FOR UPDATE
				""",
			cancellationToken
		);
	}

	private static async Task _LockRowsAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> ids,
		Func<Guid[], FormattableString> buildSql,
		CancellationToken cancellationToken
	) {
		if (ids.Count == 0) {
			return;
		}

		var orderedIds = ids.Distinct().OrderBy(id => id).ToArray();

		_ = await dbContext.Database.ExecuteSqlAsync(buildSql(orderedIds), cancellationToken);
	}

	private static async Task<List<UserAccountRole>> _LockAndMaterializeLinksAsync(
		AppDbContext dbContext,
		IReadOnlyCollection<Guid> ids,
		Func<Guid[], FormattableString> buildSql,
		CancellationToken cancellationToken
	) {
		if (ids.Count == 0) {
			return [];
		}

		var distinctIds = ids.Distinct().ToArray();

		return await dbContext.UserAccountRole
			.FromSql(buildSql(distinctIds))
			.ToListAsync(cancellationToken);
	}
}
