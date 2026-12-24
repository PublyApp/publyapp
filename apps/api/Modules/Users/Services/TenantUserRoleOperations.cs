using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

/// <summary>
/// Replaces a member's whole role set in one transaction (one Save = one commit, never a
/// half-changed member). Lock order: actor user, tenant, roles, account, links — see
/// <see cref="TenantMembershipLockOrder"/>.
/// </summary>
internal static class TenantUserRoleOperations {
	internal static async Task<ReplaceTenantUserRolesResult> ReplaceAsync(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor,
		ReplaceTenantUserRolesArgs args,
		CancellationToken cancellationToken
	) {
		var wanted = args.RoleIds.Distinct().ToList();
		var maxRolesPerUser = AppEnvironment.Instance.MAX_ROLES_PER_USER;
		if (wanted.Count > maxRolesPerUser) {
			return new ReplaceTenantUserRolesResult.TooManyRoles(maxRolesPerUser);
		}

		// READ COMMITTED, like every path of the lock order: see TenantMembershipLockOrder.
		await using var transaction =
			await dbContext.Database.BeginTransactionAsync(cancellationToken);

		try {
			var result = await TenantUserRoleOperations._ReplaceUnderLocksAsync(
				dbContext, httpContextAccessor, args.Member, wanted, args.ExpectedRoleIds, cancellationToken
			);
			if (result is ReplaceTenantUserRolesResult.Success) {
				await transaction.CommitAsync(cancellationToken);
			} else {
				await transaction.RollbackAsync(cancellationToken);
			}

			return result;
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	private static async Task<ReplaceTenantUserRolesResult> _ReplaceUnderLocksAsync(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor,
		TenantMemberActionArgs args,
		List<Guid> wanted,
		IReadOnlyCollection<Guid> expectedRoleIds,
		CancellationToken cancellationToken
	) {
		var (tenantId, userId, actor) = (args.TenantId, args.UserId, args.Actor);

		// Step 1, the ACTOR's identity: the audit rows below insert with a foreign key on the
		// actor's users row (FOR KEY SHARE, at the end of the transaction). Taking that row
		// FOR UPDATE first keeps users before tenants, so global suspension or a profile
		// update of the actor (identity mutex holders) cannot deadlock with this path.
		await TenantMembershipLockOrder.LockUserIdentityRowsAsync(dbContext, [actor.UserId], cancellationToken);

		// Step 2. The tenant row serializes every role change of this tenant, so the Owner
		// checks and the last-holder count below cannot be skewed by a concurrent one.
		await TenantMembershipLockOrder.LockTenantRowsAsync(dbContext, [tenantId], cancellationToken);

		var accountId = await dbContext.UserAccount
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(ua => ua.TenantId == tenantId && ua.UserId == userId)
			.Select(ua => ua.Id)
			.FirstOrDefaultAsync(cancellationToken);
		if (accountId is not Guid memberAccountId) {
			return new ReplaceTenantUserRolesResult.NotFound();
		}

		// Step 3. Unknown, deleted and other-tenant roles are all "missing".
		var roles = await TenantMembershipLockOrder.LockLiveTenantRolesAsync(
			dbContext, tenantId, wanted, cancellationToken
		);
		var missing = wanted.Except(roles.Select(r => r.GetRequiredId())).ToList();
		if (missing.Count > 0) {
			return TenantUserRoleOperations._RefuseMissing(missing, expectedRoleIds);
		}

		// Step 4: re-validates the membership that the read above only found.
		var member = await TenantMembershipLockOrder.LockLiveTenantAccountAsync(
			dbContext, tenantId, memberAccountId, cancellationToken
		);
		if (member is null) {
			return new ReplaceTenantUserRolesResult.NotFound();
		}

		// A non-Owner may not change any role of an Owner (same rule as suspend and remove).
		if (!await TenantUserMembershipOperations.ActorMayActOnAsync(
			dbContext, tenantId, userId, actor, cancellationToken
		)) {
			return new ReplaceTenantUserRolesResult.ActorNotFullAccess();
		}

		// Step 5: the survivors, locked.
		var links = await TenantMembershipLockOrder.LockAndMaterializeLinksForAccountsAsync(
			dbContext, [memberAccountId], cancellationToken
		);
		var currentIds = links.Select(l => l.RoleId).ToList();
		var current = await dbContext.Role
			.Where(r => r.Id != null && currentIds.Contains(r.Id.Value) && !r.IsDeleted)
			.ToListAsync(cancellationToken);

		var removed = current.Where(r => !wanted.Contains(r.GetRequiredId())).ToList();
		var added = roles.Where(r => !currentIds.Contains(r.GetRequiredId())).ToList();
		if (removed.Count == 0 && added.Count == 0) {
			return new ReplaceTenantUserRolesResult.Success(Changed: false);
		}

		// The editor's view is stale: another admin changed this member since it was opened.
		if (!current.Select(r => r.GetRequiredId()).ToHashSet().SetEquals(expectedRoleIds)) {
			return new ReplaceTenantUserRolesResult.RolesChangedMeanwhile();
		}

		// Giving roles: full access only to a full-access actor, and no permission the actor does
		// not hold. Runs under the tenant lock (step 2) with the added roles locked (step 3), so
		// no other member-role change slips in between. Staff edits of the actor's own roles or
		// of role permissions do not take these locks: they land either just before or just
		// after this check, which is the same outcome as a change made a moment earlier or later.
		// Kept roles are not re-checked.
		var refusal = await TenantUserRoleOperations._RefuseUngrantableAsync(
			dbContext, actor, added, cancellationToken
		);
		if (refusal is not null) {
			return refusal;
		}

		if (removed.Any(r => r.IsFullAccess)
			&& await FullAccessRoleQueries.IsLastActiveTenantHolderAsync(
				dbContext, tenantId, member, cancellationToken
			)) {
			return new ReplaceTenantUserRolesResult.CannotRemoveLastAdmin();
		}

		var memberAudit = new TenantRoleMemberAuditData(
			memberAccountId,
			userId,
			current.Any(r => r.IsFullAccess)
		);
		foreach (var role in removed) {
			dbContext.ForceHardDelete(links.Single(l => l.RoleId == role.GetRequiredId()));
			TenantUserRoleOperations._Audit(
				dbContext, httpContextAccessor, args, RoleAuditActions.Tenant.Role.User.Unassigned, role, memberAudit
			);
		}
		foreach (var role in added) {
			_ = await dbContext.UserAccountRole.AddAsync(
				new UserAccountRole { UserAccountId = memberAccountId, RoleId = role.GetRequiredId() },
				cancellationToken
			);
			TenantUserRoleOperations._Audit(
				dbContext, httpContextAccessor, args, RoleAuditActions.Tenant.Role.User.Assigned, role, memberAudit
			);
		}

		await dbContext.SaveChangesAsync(cancellationToken);

		return new ReplaceTenantUserRolesResult.Success(Changed: true);
	}

	private static async Task<ReplaceTenantUserRolesResult?> _RefuseUngrantableAsync(
		AppDbContext dbContext,
		RoleAssignmentActor actor,
		List<Role> added,
		CancellationToken cancellationToken
	) {
		var verdict = await RoleAssignmentQueries.CheckGrantAsync(
			dbContext, actor, added.Select(r => r.GetRequiredId()).ToList(), cancellationToken
		);
		if (verdict == RoleGrantVerdict.FullAccessReserved) {
			return new ReplaceTenantUserRolesResult.CannotGrantFullAccess();
		}
		if (verdict == RoleGrantVerdict.PermissionsNotHeld) {
			return new ReplaceTenantUserRolesResult.CannotGrantUnheldPermissions();
		}
		if (verdict is not RoleGrantVerdict.Allowed) {
			throw new InvalidOperationException($"Unknown grant verdict: {verdict}");
		}

		return null;
	}

	// A role the editor opened with that was deleted meanwhile is a stale view (409): "remove it
	// from the list" would fail again on the next save. Only a role newly picked is "gone" (422).
	private static ReplaceTenantUserRolesResult _RefuseMissing(
		List<Guid> missing, IReadOnlyCollection<Guid> expectedRoleIds
	) {
		return missing.Any(expectedRoleIds.Contains)
			? new ReplaceTenantUserRolesResult.RolesChangedMeanwhile()
			: new ReplaceTenantUserRolesResult.InvalidRoles(missing);
	}

	private static void _Audit(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor,
		TenantMemberActionArgs args,
		string action,
		Role role,
		TenantRoleMemberAuditData memberAudit
	) {
		TenantRoleUserAudit.Add(
			dbContext,
			httpContextAccessor,
			args.Actor.UserId,
			args.TenantId,
			action,
			new TenantRoleAuditData(role.GetRequiredId(), role.Name, role.Description, role.IsDefault),
			memberAudit
		);
	}
}
