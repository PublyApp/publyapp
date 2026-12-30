using System.Data;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

internal static class TenantUserMembershipOperations {

	internal static async Task<RemoveUserFromTenantResult> RemoveUserFromTenantAsync(
		AppDbContext dbContext,
		TenantMemberActionArgs args,
		CancellationToken cancellationToken = default
	) {
		var (tenantId, userId, actor) = (args.TenantId, args.UserId, args.Actor);
		// Find the user account for this tenant
		var userAccount = await (
			from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
			where ua.TenantId == tenantId
				&& ua.UserId == userId
			select ua
		).FirstOrDefaultAsync(cancellationToken);

		if (userAccount is null) {
			return new RemoveUserFromTenantResult.NotFound();
		}

		// Wrap admin check and soft delete in a transaction to prevent race conditions.
		// READ COMMITTED (not SERIALIZABLE) is required by TenantMembershipLockOrder: this
		// transaction blocks on row locks and must then read what the winner committed, which
		// only a per-statement snapshot gives. The last-admin invariant is protected by the
		// tenant row lock below instead of by SSI.
		await using var transaction =
			await dbContext.Database.BeginTransactionAsync(cancellationToken);

		try {
			// TenantMembershipLockOrder step 2: serialize every admin-reducing path for this
			// tenant before counting admins, so the count includes concurrent removals.
			await TenantMembershipLockOrder.LockTenantRowsAsync(
				dbContext,
				[tenantId],
				cancellationToken
			);

			if (!await TenantUserMembershipOperations.ActorMayActOnAsync(
				dbContext, tenantId, userId, actor, cancellationToken
			)) {
				await transaction.RollbackAsync(cancellationToken);
				return new RemoveUserFromTenantResult.ActorNotFullAccess();
			}

			// Check if this user is the last full-access role holder
			if (await FullAccessRoleQueries.IsFullAccessAccountAsync(
				dbContext,
				userAccount.GetRequiredId(),
				cancellationToken
			)) {
				var isRemovingActiveAdmin = await TenantUserMembershipOperations.IsActiveTenantAdminAsync(
					dbContext,
					tenantId,
					userId,
					cancellationToken
				);
				var activeAdminCount = isRemovingActiveAdmin
					? await TenantUserMembershipOperations._CountActiveTenantAdminsAsync(
						dbContext,
						tenantId,
						cancellationToken
					)
					: 0;

				if (isRemovingActiveAdmin && activeAdminCount <= 1) {
					// Explicit rollback: this exit holds the tenant row lock, and the
					// error-exit discipline does not rely on disposal.
					await transaction.RollbackAsync(cancellationToken);
					return new RemoveUserFromTenantResult.CannotRemoveLastAdmin();
				}
			}

			// Soft delete the user account
			userAccount.IsDeleted = true;
			userAccount.DeletedAt = DateTime.UtcNow;
			await TenantUserMembershipOperations.RemoveUserAccountRoleLinksAsync(
				dbContext,
				userAccount.GetRequiredId(),
				cancellationToken
			);
			await dbContext.SaveChangesAsync(cancellationToken);

			await transaction.CommitAsync(cancellationToken);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}

		return new RemoveUserFromTenantResult.Success();
	}

	internal static async Task<BulkTenantUserActionResult> BulkRemoveUsersFromTenantAsync(
		AppDbContext dbContext,
		BulkRemoveUsersFromTenantArgs args,
		CancellationToken cancellationToken = default
	) {
		var tenantId = args.TenantId;
		var requestedUserIds = args.UserIds.Distinct().ToList();
		if (requestedUserIds.Count == 0) {
			return new BulkTenantUserActionResult(0, 0, []);
		}

		// Wrap the batch in a single transaction so the admin-count invariant is checked as one
		// unit, mirroring the single-item path. READ COMMITTED for the same reason as that path:
		// see TenantMembershipLockOrder.
		await using var transaction = await dbContext.Database.BeginTransactionAsync(
			cancellationToken
		);

		try {
			// TenantMembershipLockOrder step 2, before the admin count below.
			await TenantMembershipLockOrder.LockTenantRowsAsync(
				dbContext,
				[tenantId],
				cancellationToken
			);

			var accounts = await (
				from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
				join u in dbContext.User on ua.UserId equals u.Id
				where ua.TenantId == tenantId
					&& requestedUserIds.Contains(ua.UserId)
				select new { Account = ua, User = u }
			).ToListAsync(cancellationToken);

			// Grouped rather than a plain ToDictionary: historical rows created before
			// the ux_user_accounts_tenant_active constraint was backfilled may still
			// contain duplicate active memberships for a single user, and a bare
			// ToDictionary throws on the second key. Deterministically picking the
			// newest row to act on keeps this bulk operation from 500ing on legacy
			// duplicate data; it does not itself repair the duplicate.
			var accountByUserId = accounts
				.GroupBy(row => row.Account.UserId)
				.ToDictionary(
					group => group.Key,
					group => group.OrderByDescending(row => row.Account.CreatedAt).First()
				);
			var activeAdminCount = await TenantUserMembershipOperations._CountActiveTenantAdminsAsync(
				dbContext,
				tenantId,
				cancellationToken
			);

			var failedItems = new List<BulkTenantUserActionFailedItem>();
			var succeededAccountIds = new List<Guid>();

			var refusedOwners = await TenantUserMembershipOperations._FindOwnersTheActorMayNotActOnAsync(
				dbContext, args, requestedUserIds, cancellationToken
			);
			failedItems.AddRange(refusedOwners.Select(
				id => new BulkTenantUserActionFailedItem(id, ResponseKeys.CannotActOnOwner.Value)
			));
			requestedUserIds.RemoveAll(refusedOwners.Contains);

			foreach (var userId in requestedUserIds) {
				if (!accountByUserId.TryGetValue(userId, out var row)) {
					// Stable token, not prose — the handler's wire contract maps this
					// straight through so the frontend can translate it, rather than
					// an English string it would have to pattern-match.
					failedItems.Add(
						new BulkTenantUserActionFailedItem(userId, "not-found")
					);
					continue;
				}

				var account = row.Account;
				var user = row.User;
				var isActiveAdmin = await FullAccessRoleQueries.IsFullAccessAccountAsync(
						dbContext,
						account.GetRequiredId(),
						cancellationToken
					)
					&& account.IsUsableFor(user);

				if (isActiveAdmin) {
					if (activeAdminCount <= 1) {
						failedItems.Add(
							new BulkTenantUserActionFailedItem(
								userId,
								"last-admin"
							)
						);
						continue;
					}

					activeAdminCount--;
				}

				account.IsDeleted = true;
				account.DeletedAt = DateTime.UtcNow;
				succeededAccountIds.Add(account.GetRequiredId());
			}

			if (succeededAccountIds.Count > 0) {
				// TenantMembershipLockOrder step 4, batched: pin every account being removed
				// (in a deterministic id order) before touching their junction rows, so a
				// concurrent tenant-role assign cannot leave a link behind a removed
				// membership.
				await TenantMembershipLockOrder.LockUserAccountRowsAsync(
					dbContext,
					succeededAccountIds,
					cancellationToken
				);

				// Step 5: lock and materialize in one statement. This is what makes the batch
				// see links committed while it waited, and hands back only survivors so a
				// concurrent role-delete cleanup cannot turn this into a tracked delete of
				// an already-deleted row.
				var links = await TenantMembershipLockOrder
					.LockAndMaterializeLinksForAccountsAsync(
						dbContext,
						succeededAccountIds,
						cancellationToken
					);
				dbContext.UserAccountRole.RemoveRange(links);
			}

			await dbContext.SaveChangesAsync(cancellationToken);
			await transaction.CommitAsync(cancellationToken);

			return new BulkTenantUserActionResult(
				SucceededCount: succeededAccountIds.Count,
				FailedCount: failedItems.Count,
				FailedItems: failedItems
			);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	internal static async Task<SuspendTenantUserResult> SuspendTenantUserAsync(
		AppDbContext dbContext,
		TenantMemberActionArgs args,
		CancellationToken cancellationToken = default
	) {
		var (tenantId, userId, actor) = (args.TenantId, args.UserId, args.Actor);
		// Find the user account for this tenant
		var userAccount = await (
			from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
			join u in dbContext.User on ua.UserId equals u.Id
			where ua.TenantId == tenantId
				&& ua.UserId == userId
				&& !u.IsDeleted
			select new { User = u, Account = ua }
		).FirstOrDefaultAsync(cancellationToken);

		if (userAccount is null) {
			return new SuspendTenantUserResult.NotFound();
		}

		var account = userAccount.Account;

		if (account.IsSuspended()) {
			return new SuspendTenantUserResult.AlreadySuspended();
		}

		// Wrap the admin check and atomic update in the same READ COMMITTED transaction as
		// the removal path. The tenant row lock below protects the cross-row COUNT invariant.
		await using var transaction =
			await dbContext.Database.BeginTransactionAsync(cancellationToken);

		TenantUserData updatedUserData;

		try {
			// TenantMembershipLockOrder step 2: serialize every admin-reducing path for this
			// tenant before counting admins, so the count includes concurrent mutations.
			await TenantMembershipLockOrder.LockTenantRowsAsync(
				dbContext,
				[tenantId],
				cancellationToken
			);

			if (!await TenantUserMembershipOperations.ActorMayActOnAsync(
				dbContext, tenantId, userId, actor, cancellationToken
			)) {
				await transaction.RollbackAsync(cancellationToken);
				return new SuspendTenantUserResult.ActorNotFullAccess();
			}

			// Derive admin status after the lock instead of trusting the account loaded before
			// this transaction: a concurrent promotion may have committed while we waited.
			var isSuspendingActiveAdmin = await TenantUserMembershipOperations.IsActiveTenantAdminAsync(
				dbContext,
				tenantId,
				userId,
				cancellationToken
			);
			var activeAdminCount = isSuspendingActiveAdmin
				? await TenantUserMembershipOperations._CountActiveTenantAdminsAsync(
					dbContext,
					tenantId,
					cancellationToken
				)
				: 0;

			if (isSuspendingActiveAdmin && activeAdminCount <= 1) {
				await transaction.RollbackAsync(cancellationToken);
				return new SuspendTenantUserResult.CannotSuspendLastAdmin();
			}

			// Use atomic update for race-condition safety
			var rowsAffected = await dbContext.UserAccount
				.Where(UserAccount.IsLiveTenantMembership)
				.Where(ua =>
					ua.TenantId == tenantId
					&& ua.UserId == userId
					&& ua.Status != AccountStatus.Suspended
				)
				.ExecuteUpdateAsync(setters => setters
					.SetProperty(ua => ua.Status, AccountStatus.Suspended)
					.SetProperty(ua => ua.UpdatedAt, DateTime.UtcNow),
					cancellationToken);

			if (rowsAffected == 0) {
				await transaction.RollbackAsync(cancellationToken);
				return new SuspendTenantUserResult.AlreadySuspended();
			}

			// Re-fetch to return current state
			var updatedAccount = await (
				from ua in dbContext.UserAccount
					.AsNoTracking()
				join u in dbContext.User on ua.UserId equals u.Id
				where ua.TenantId == tenantId
					&& ua.UserId == userId
					&& ua.Scope == AccountScope.Tenant
				select new { User = u, Account = ua }
			).FirstOrDefaultAsync(cancellationToken);

			if (updatedAccount is null) {
				throw new InvalidOperationException(
					"User account not found after successful suspend. "
					+ "This indicates a data integrity issue."
				);
			}

			updatedUserData = await TenantUserMembershipOperations._BuildTenantUserDataAsync(
				dbContext,
				updatedAccount.User,
				updatedAccount.Account,
				cancellationToken
			);

			await transaction.CommitAsync(cancellationToken);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}

		return new SuspendTenantUserResult.Success(updatedUserData);
	}

	internal static async Task<ReactivateTenantUserResult> ReactivateTenantUserAsync(
		AppDbContext dbContext,
		TenantMemberActionArgs args,
		CancellationToken cancellationToken = default
	) {
		var (tenantId, userId, actor) = (args.TenantId, args.UserId, args.Actor);
		// Find the user account for this tenant
		var userAccount = await (
			from ua in dbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
				.AsNoTracking()
			join u in dbContext.User on ua.UserId equals u.Id
			where ua.TenantId == tenantId
				&& ua.UserId == userId
				&& !u.IsDeleted
			select new { User = u, Account = ua }
		).FirstOrDefaultAsync(cancellationToken);

		if (userAccount is null) {
			return new ReactivateTenantUserResult.NotFound();
		}

		var account = userAccount.Account;

		if (!account.IsSuspended()) {
			return new ReactivateTenantUserResult.NotSuspended();
		}

		await using var transaction =
			await dbContext.Database.BeginTransactionAsync(cancellationToken);

		try {
			// Not an admin-count change: the lock closes the race with role changes on Owners.
			await TenantMembershipLockOrder.LockTenantRowsAsync(
				dbContext,
				[tenantId],
				cancellationToken
			);

			if (!await TenantUserMembershipOperations.ActorMayActOnAsync(
				dbContext, tenantId, userId, actor, cancellationToken
			)) {
				await transaction.RollbackAsync(cancellationToken);
				return new ReactivateTenantUserResult.ActorNotFullAccess();
			}

			// Use atomic update for race-condition safety
			var rowsAffected = await dbContext.UserAccount
				.Where(UserAccount.IsLiveTenantMembership)
				.Where(ua =>
					ua.TenantId == tenantId
					&& ua.UserId == userId
					&& ua.Status == AccountStatus.Suspended
				)
				.ExecuteUpdateAsync(setters => setters
					.SetProperty(ua => ua.Status, AccountStatus.Active)
					.SetProperty(ua => ua.UpdatedAt, DateTime.UtcNow),
					cancellationToken);

			if (rowsAffected == 0) {
				await transaction.RollbackAsync(cancellationToken);
				return new ReactivateTenantUserResult.NotSuspended();
			}

			await transaction.CommitAsync(cancellationToken);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}

		// Re-fetch to return current state
		var updatedAccount = await (
			from ua in dbContext.UserAccount
				.AsNoTracking()
			join u in dbContext.User on ua.UserId equals u.Id
			where ua.TenantId == tenantId
				&& ua.UserId == userId
				&& ua.Scope == AccountScope.Tenant
			select new { User = u, Account = ua }
		).FirstOrDefaultAsync(cancellationToken);

		if (updatedAccount is null) {
			throw new InvalidOperationException(
				"User account not found after successful reactivate. "
				+ "This indicates a data integrity issue."
			);
		}

		return new ReactivateTenantUserResult.Success(
			await TenantUserMembershipOperations._BuildTenantUserDataAsync(
				dbContext,
				updatedAccount.User,
				updatedAccount.Account,
				cancellationToken
			)
		);
	}

	// The owners among these users that the actor of a bulk action may not act on.
	private static async Task<HashSet<Guid>> _FindOwnersTheActorMayNotActOnAsync(
		AppDbContext dbContext,
		BulkRemoveUsersFromTenantArgs args,
		IReadOnlyCollection<Guid> userIds,
		CancellationToken cancellationToken
	) {
		var refused = new HashSet<Guid>();
		foreach (var userId in userIds) {
			if (!await TenantUserMembershipOperations.ActorMayActOnAsync(
				dbContext, args.TenantId, userId, args.Actor, cancellationToken
			)) {
				_ = refused.Add(userId);
			}
		}

		return refused;
	}

	// Owner protection, for a staff actor too (it asks for full access in staff scope); call it inside the tenant row lock. Account-based on purpose, so a
	// suspended Owner stays protected: never swap in IsFullAccessUserAsync, it ignores suspended accounts.
	internal static async Task<bool> ActorMayActOnAsync(
		AppDbContext dbContext,
		Guid tenantId,
		Guid targetUserId,
		RoleAssignmentActor actor,
		CancellationToken cancellationToken
	) {
		var targetAccountIds = await dbContext.UserAccount
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(ua => ua.TenantId == tenantId && ua.UserId == targetUserId)
			.Select(ua => ua.Id)
			.ToListAsync(cancellationToken);

		foreach (var accountId in targetAccountIds.OfType<Guid>()) {
			if (await FullAccessRoleQueries.IsFullAccessAccountAsync(
				dbContext, accountId, cancellationToken
			)) {
				return await RoleAssignmentQueries.ActorHasFullAccessAsync(
					dbContext, actor, cancellationToken
				);
			}
		}

		return true;
	}

	internal static async Task<bool> IsActiveTenantAdminAsync(
		AppDbContext dbContext,
		Guid tenantId,
		Guid userId,
		CancellationToken cancellationToken
	) {
		return await (
			from ua in TenantUserMembershipOperations._BuildActiveTenantAdminAccountsQuery(dbContext, tenantId)
			where ua.UserId == userId
			select ua
		).AnyAsync(cancellationToken);
	}

	internal static async Task<bool> TenantHasAnotherActiveAdminAsync(
		AppDbContext dbContext,
		Guid tenantId,
		Guid userId,
		CancellationToken cancellationToken
	) {
		return await (
			from ua in TenantUserMembershipOperations._BuildActiveTenantAdminAccountsQuery(dbContext, tenantId)
			where ua.UserId != userId
			select ua
		).AnyAsync(cancellationToken);
	}

	internal static async Task RemoveUserAccountRoleLinksAsync(
		AppDbContext dbContext,
		Guid userAccountId,
		CancellationToken cancellationToken
	) {
		// TenantMembershipLockOrder step 4: pin the account row before touching its junction
		// rows. Without this, a concurrent tenant-role assign could insert a link after this
		// enumeration and leave a live link behind a removed membership.
		await TenantMembershipLockOrder.LockUserAccountRowsAsync(
			dbContext,
			[userAccountId],
			cancellationToken
		);

		// Step 5: lock and materialize in one statement. UserAccountRole is current
		// membership state — hard-delete links when membership is removed or restored so stale
		// permissions cannot return. Locking here also means a concurrent role-delete cleanup
		// hands us only survivors instead of a row it already deleted.
		var links = await TenantMembershipLockOrder.LockAndMaterializeLinksForAccountsAsync(
			dbContext,
			[userAccountId],
			cancellationToken
		);

		dbContext.UserAccountRole.RemoveRange(links);
	}

	private static IQueryable<UserAccount> _BuildActiveTenantAdminAccountsQuery(
		AppDbContext dbContext,
		Guid tenantId
	) {
		// "Admin" is now exactly "holds the tenant's full-access system role".
		// A globally suspended User cannot satisfy tenant last-admin protection,
		// even when the tenant membership row itself is still active.
		return FullAccessRoleQueries.ActiveTenantFullAccessAccounts(dbContext, tenantId);
	}

	private static async Task<TenantUserData> _BuildTenantUserDataAsync(
		AppDbContext dbContext,
		User user,
		UserAccount account,
		CancellationToken cancellationToken
	) {
		return new TenantUserData {
			User = user,
			Account = account,
			IsFullAccess = await FullAccessRoleQueries.IsFullAccessAccountAsync(
				dbContext, account.GetRequiredId(), cancellationToken),
			Roles = await (
				from uap in dbContext.UserAccountRole
				join p in dbContext.Role on uap.RoleId equals p.Id
				where uap.UserAccountId == account.GetRequiredId() && !p.IsDeleted
				orderby p.Name
				select p.Name
			).ToListAsync(cancellationToken)
		};
	}

	private static async Task<int> _CountActiveTenantAdminsAsync(
		AppDbContext dbContext,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		return await TenantUserMembershipOperations._BuildActiveTenantAdminAccountsQuery(dbContext, tenantId)
			.CountAsync(cancellationToken);
	}
}
