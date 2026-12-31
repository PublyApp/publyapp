using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Roles.Services;

public sealed record TenantRoleAuditData(
	Guid RoleId,
	string RoleName,
	string? Description,
	bool IsDefault,
	string? Icon = null,
	string? Tone = null
) {
	/// <summary>
	/// The submitted fields whose value really differs between this previous state
	/// and <paramref name="updated"/>, as old/new pairs keyed by the audit field name.
	/// </summary>
	public Dictionary<string, object?> ChangedFields(
		TenantRoleItem updated,
		UpdateTenantRoleArgs requested
	) {
		var changed = new Dictionary<string, object?>();
		RoleAudit.AddIfChanged(changed, "name", requested.Name, this.RoleName, updated.Name);
		RoleAudit.AddIfChanged(
			changed, "description", requested.Description, this.Description, updated.Description
		);
		RoleAudit.AddIfChanged(changed, "icon", requested.Icon, this.Icon, updated.Icon);
		RoleAudit.AddIfChanged(changed, "tone", requested.Tone, this.Tone, updated.Tone);
		return changed;
	}

}

public sealed record CreateTenantRoleArgs(
	Guid TenantId,
	string Name,
	string? Description,
	string? Icon,
	string? Tone,
	List<string> PermissionKeys
);

public abstract record CreateTenantRoleResult {
	public sealed record Success(
		TenantRoleItem Role,
		List<string> InitialPermissionKeys
	)
		: CreateTenantRoleResult;

	public sealed record TenantNotFound : CreateTenantRoleResult;

	public sealed record RoleNameExists(string Name)
		: CreateTenantRoleResult;

	public sealed record InvalidPermissions(List<string> InvalidKeys)
		: CreateTenantRoleResult;
}

public sealed record UpdateTenantRoleArgs(
	Guid TenantId,
	Guid RoleId,
	PatchField<string?> Name,
	PatchField<string?> Description,
	PatchField<string?> Icon,
	PatchField<string?> Tone
);

public abstract record UpdateTenantRoleResult {
	public sealed record Success(
		TenantRoleItem Role,
		TenantRoleAuditData PreviousRole
	)
		: UpdateTenantRoleResult;

	public sealed record RoleNotFound : UpdateTenantRoleResult;

	public sealed record SystemRoleProtected : UpdateTenantRoleResult;

	public sealed record RoleNameExists(string Name)
		: UpdateTenantRoleResult;
}

public sealed record DeleteTenantRoleArgs(
	Guid TenantId,
	Guid RoleId
);

// Tenant bulk-delete input used by staff endpoints. Duplicates are trimmed before DB
// work to keep result counts stable.
public sealed record BulkDeleteTenantRolesArgs(
	Guid TenantId,
	IReadOnlyList<Guid> RoleIds
);

public abstract record DeleteTenantRoleResult {
	public sealed record Success(
		TenantRoleAuditData Role,
		int DeletedRoleCount
	)
		: DeleteTenantRoleResult;

	public sealed record RoleNotFound : DeleteTenantRoleResult;

	public sealed record SystemRoleProtected : DeleteTenantRoleResult;

	public sealed record DefaultRoleDeletionNotAllowed : DeleteTenantRoleResult;
}

public sealed record SetTenantRolePermissionArgs(
	Guid TenantId,
	Guid RoleId,
	string PermissionKey,
	bool IsAssigned
);

public abstract record SetTenantRolePermissionResult {
	public sealed record Success(
		TenantRoleAuditData Role,
		bool Changed
	) : SetTenantRolePermissionResult;

	public sealed record RoleNotFound : SetTenantRolePermissionResult;

	public sealed record SystemRoleProtected : SetTenantRolePermissionResult;

	public sealed record PermissionNotFound : SetTenantRolePermissionResult;
}

/// <summary>
/// Identity of the tenant member a role assignment was toggled for, captured for audit.
/// </summary>
public sealed record TenantRoleMemberAuditData(
	Guid UserAccountId,
	Guid UserId,
	bool IsFullAccess
);

/// <summary>Removes one member from a tenant role. Assigning goes through <see cref="AssignTenantRoleUsersArgs"/>.</summary>
public sealed record SetTenantRoleUserArgs(
	Guid TenantId,
	Guid RoleId,
	Guid UserAccountId,
	// The acting staff user. The audit entry is written inside this operation's transaction,
	// so the actor must travel with the request rather than be resolved afterwards.
	Guid ActorUserId
);

public abstract record SetTenantRoleUserResult {
	public sealed record Success(
		TenantRoleAuditData Role,
		TenantRoleMemberAuditData Member,
		bool Changed
	) : SetTenantRoleUserResult;

	public sealed record RoleNotFound : SetTenantRoleUserResult;

	public sealed record MemberNotFound : SetTenantRoleUserResult;

	/// <summary>Unassigning this link would leave the tenant with no active full-access holder.</summary>
	public sealed record LastFullAccessRoleAssignment : SetTenantRoleUserResult;
}


public sealed record AssignTenantRoleUsersArgs(
	Guid TenantId,
	Guid RoleId,
	List<Guid> UserAccountIds,
	Guid ActorUserId
);

public enum TenantRoleUserAssignStatus {
	Assigned,
	AlreadyAssigned,
	MemberNotFound,
	MaxRolesPerUserExceeded,
}

/// <summary>Per requested account, in request order (duplicates collapsed).</summary>
public sealed record TenantRoleUserAssignOutcome(
	Guid UserAccountId,
	TenantRoleUserAssignStatus Status
);

public abstract record AssignTenantRoleUsersResult {
	public sealed record Success(
		TenantRoleAuditData Role,
		List<TenantRoleUserAssignOutcome> Outcomes
	) : AssignTenantRoleUsersResult;

	public sealed record RoleNotFound : AssignTenantRoleUsersResult;
}

public interface ITenantRoleAsStaffService {
	Task<Role> GetOrCreateDefaultTenantRoleAsync(
		Guid tenantId,
		CancellationToken cancellationToken = default
	);

	Task<CreateTenantRoleResult> CreateTenantRoleAsync(
		CreateTenantRoleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<UpdateTenantRoleResult> UpdateTenantRoleAsync(
		UpdateTenantRoleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<DeleteTenantRoleResult> DeleteTenantRoleAsync(
		DeleteTenantRoleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<BulkRoleActionResult> BulkDeleteTenantRolesAsync(
		BulkDeleteTenantRolesArgs args,
		CancellationToken cancellationToken = default
	);

	Task<SetTenantRolePermissionResult> SetTenantRolePermissionAsync(
		SetTenantRolePermissionArgs args,
		CancellationToken cancellationToken = default
	);

	Task<SetTenantRoleUserResult> SetTenantRoleUserAsync(
		SetTenantRoleUserArgs args,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// The one assign rule, for one member or many: a single transaction, partial success per
	/// member, all-or-nothing on any unexpected error.
	/// </summary>
	Task<AssignTenantRoleUsersResult> AssignTenantRoleUsersAsync(
		AssignTenantRoleUsersArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class TenantRoleAsStaffService : ITenantRoleAsStaffService {
	private readonly AppDbContext _DbContext;
	private readonly ILogger<TenantRoleAsStaffService> _Logger;
	private readonly IHttpContextAccessor _HttpContextAccessor;

	public TenantRoleAsStaffService(
		AppDbContext dbContext,
		ILogger<TenantRoleAsStaffService> logger,
		// Framework infrastructure, not a domain service: this is the same accessor
		// AuditLogService uses to stamp ip/user-agent, so audit rows written transactionally
		// here are shape-identical to the ones it writes.
		IHttpContextAccessor httpContextAccessor
	) {
		this._DbContext = dbContext;
		this._Logger = logger;
		this._HttpContextAccessor = httpContextAccessor;
	}

	public async Task<Role> GetOrCreateDefaultTenantRoleAsync(
		Guid tenantId,
		CancellationToken cancellationToken = default
	) {
		var query =
			from p in this._DbContext.Role
			where p.Scope == RoleScope.Tenant
				&& p.TenantId == tenantId
				&& p.IsDefault
				&& !p.IsDeleted
			select p;

		var defaultRole = await query.FirstOrDefaultAsync(cancellationToken);
		if (defaultRole is not null) {
			return defaultRole;
		}

		defaultRole = Role.CreateTenantRole(
			tenantId,
			name: SystemRoleNames.TenantDefault,
			description: "Default role with no permissions",
			isDefault: true
		);

		var savedDefaultRole = await this._DbContext.Role.AddAsync(
			defaultRole,
			cancellationToken
		);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		if (this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"Created missing default tenant role for tenant {TenantId}",
				tenantId
			);
		}

		return savedDefaultRole.Entity;
	}

	public async Task<CreateTenantRoleResult> CreateTenantRoleAsync(
		CreateTenantRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		var tenantExists = await (
			from t in this._DbContext.Tenant
			where t.Id == args.TenantId
				&& !t.IsDeleted
			select t.Id
		).AnyAsync(cancellationToken);

		if (!tenantExists) {
			return new CreateTenantRoleResult.TenantNotFound();
		}

		var normalizedName = args.Name.Trim();
		var normalizedDescription = args.Description?.Trim();
		var normalizedPermissionKeys = args.PermissionKeys
			.Select(key => key.Trim())
			.Where(key => !string.IsNullOrWhiteSpace(key))
			.Distinct(StringComparer.Ordinal)
			.OrderBy(key => key, StringComparer.Ordinal)
			.ToList();

		var roleExists = await (
			from p in this._DbContext.Role
			where p.TenantId == args.TenantId
				&& p.Scope == RoleScope.Tenant
				&& !p.IsDeleted
				&& p.Name == normalizedName
			select p.Id
		).AnyAsync(cancellationToken);

		if (roleExists) {
			return new CreateTenantRoleResult.RoleNameExists(normalizedName);
		}

		var validPermissionKeys = await (
			from permission in this._DbContext.Permission
			where normalizedPermissionKeys.Contains(permission.Key)
				&& permission.Scope == PermissionScope.Tenant
				&& !permission.IsDeleted
			select permission.Key
		).ToListAsync(cancellationToken);

		var invalidPermissionKeys = normalizedPermissionKeys
			.Except(validPermissionKeys, StringComparer.Ordinal)
			.ToList();

		if (invalidPermissionKeys.Count > 0) {
			return new CreateTenantRoleResult.InvalidPermissions(
				invalidPermissionKeys
			);
		}

		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		var role = Role.CreateTenantRole(
			args.TenantId,
			normalizedName,
			normalizedDescription,
			icon: args.Icon,
			tone: args.Tone
		);

		try {
			await this._DbContext.Role.AddAsync(role, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);

			var roleId = role.GetRequiredId();
			if (validPermissionKeys.Count > 0) {
				// Create uses one atomic write batch so the initial permission set cannot drift
				// away from the newly-created role if one of the inserts fails.
				var rolePermissions = validPermissionKeys
					.Select(permissionKey => new RolePermission {
						RoleId = roleId,
						PermissionKey = permissionKey
					})
					.ToList();

				await this._DbContext.RolePermission
					.AddRangeAsync(rolePermissions, cancellationToken);
				await this._DbContext.SaveChangesAsync(cancellationToken);
			}

			await transaction.CommitAsync(cancellationToken);
		} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolationOnTable(ex, "roles")) {
			// The pre-check keeps the common path friendly, but the unique index is the real
			// guard against concurrent creates or renames racing each other.
			await transaction.RollbackAsync(cancellationToken);
			this._DbContext.Entry(role).State = EntityState.Detached;
			return new CreateTenantRoleResult.RoleNameExists(normalizedName);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}

		var created = new TenantRoleItem {
			Id = role.GetRequiredId(),
			Name = role.Name,
			Description = role.Description,
			Icon = role.Icon,
			Tone = role.Tone,
			IsDefault = role.IsDefault,
			IsFullAccess = role.IsFullAccess,
			UserAccountCount = 0,
			PermissionsCount = validPermissionKeys.Count,
			CreatedAt = role.CreatedAt,
			UpdatedAt = role.UpdatedAt,
		};

		return new CreateTenantRoleResult.Success(
			created,
			validPermissionKeys
		);
	}

	public async Task<UpdateTenantRoleResult> UpdateTenantRoleAsync(
		UpdateTenantRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		var role = await (
			from p in this._DbContext.Role
			where p.Id == args.RoleId
				&& p.Scope == RoleScope.Tenant
				&& p.TenantId == args.TenantId
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);

		if (role is null) {
			return new UpdateTenantRoleResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new UpdateTenantRoleResult.SystemRoleProtected();
		}

		var previousRole = new TenantRoleAuditData(
			role.GetRequiredId(),
			role.Name,
			role.Description,
			role.IsDefault,
			role.Icon,
			role.Tone
		);

		if (args.Name.IsPresent) {
			var candidateName = args.Name.Value?.Trim();
			if (string.IsNullOrWhiteSpace(candidateName)) {
				throw new InvalidOperationException(
					"UpdateTenantRoleAsync received an invalid name. " +
					"Ensure endpoint validation ran before calling the service."
				);
			}

			var exists = await (
				from p in this._DbContext.Role
				where p.TenantId == args.TenantId
					&& p.Scope == RoleScope.Tenant
					&& !p.IsDeleted
					&& p.Id != args.RoleId
					&& p.Name == candidateName
				select p.Id
			).AnyAsync(cancellationToken);

			if (exists) {
				return new UpdateTenantRoleResult.RoleNameExists(candidateName);
			}

			role.Name = candidateName;
		}

		if (args.Description.IsPresent) {
			role.Description = args.Description.Value?.Trim();
		}

		if (args.Icon.IsPresent) {
			role.Icon = args.Icon.Value;
		}

		if (args.Tone.IsPresent) {
			role.Tone = args.Tone.Value;
		}

		try {
			await this._DbContext.SaveChangesAsync(cancellationToken);
		} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolationOnTable(ex, "roles")) {
			this._DbContext.Entry(role).State = EntityState.Detached;
			return new UpdateTenantRoleResult.RoleNameExists(role.Name);
		}

		// Role update does not touch assignments, but the response must reflect the
		// current membership count after any concurrent assignment cleanup.
		var userAccountCount = await (
			from uap in this._DbContext.UserAccountRole
			where uap.RoleId == args.RoleId
			select uap.RoleId
		).CountAsync(cancellationToken);

		var permissionsCount = await (
			from rolePermission in this._DbContext.RolePermission
			where rolePermission.RoleId == args.RoleId
			select rolePermission.RoleId
		).CountAsync(cancellationToken);

		var updated = new TenantRoleItem {
			Id = role.GetRequiredId(),
			Name = role.Name,
			Description = role.Description,
			Icon = role.Icon,
			Tone = role.Tone,
			IsDefault = role.IsDefault,
			IsFullAccess = role.IsFullAccess,
			UserAccountCount = userAccountCount,
			PermissionsCount = permissionsCount,
			CreatedAt = role.CreatedAt,
			UpdatedAt = role.UpdatedAt,
		};

		return new UpdateTenantRoleResult.Success(updated, previousRole);
	}

	public async Task<DeleteTenantRoleResult> DeleteTenantRoleAsync(
		DeleteTenantRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		try {
			var result = await this._DeleteTenantRoleCoreAsync(args, cancellationToken);

			if (result is DeleteTenantRoleResult.Success) {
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

	private async Task<DeleteTenantRoleResult> _DeleteTenantRoleCoreAsync(
		DeleteTenantRoleArgs args,
		CancellationToken cancellationToken
	) {
		// TenantMembershipLockOrder step 3: pin the role before enumerating its junction
		// rows, so a concurrent assign cannot slip a new link in behind this cleanup.
		var role = await TenantMembershipLockOrder.LockLiveTenantRoleAsync(
			this._DbContext,
			args.TenantId,
			args.RoleId,
			cancellationToken
		);

		if (role is null) {
			return new DeleteTenantRoleResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new DeleteTenantRoleResult.SystemRoleProtected();
		}

		if (role.IsDefault) {
			return new DeleteTenantRoleResult.DefaultRoleDeletionNotAllowed();
		}

		var roleAudit = new TenantRoleAuditData(
			role.GetRequiredId(),
			role.Name,
			role.Description,
			role.IsDefault
		);

		var roleIdValue = role.GetRequiredId();

		// TenantMembershipLockOrder step 5: lock and materialize the junction rows in one
		// statement. A concurrent member-removal cleanup targeting the same link hands us only
		// survivors, so we never issue a tracked delete for a row it already removed.
		var links = await TenantMembershipLockOrder.LockAndMaterializeLinksForRolesAsync(
			this._DbContext,
			[roleIdValue],
			cancellationToken
		);

		if (links.Count > 0) {
			// A deleted tenant role must stop contributing memberships immediately, so we remove
			// the junction rows instead of leaving stale memberships behind.
			this._DbContext.ForceHardDeleteRange(links);
		}

		var permissions = await (
			from pp in this._DbContext.RolePermission
			where pp.RoleId == roleIdValue
			select pp
		).ToListAsync(cancellationToken);

		if (permissions.Count > 0) {
			// Same rationale as the user-account links above: deleting the role should fully
			// detach its permission membership rows in the same transaction.
			this._DbContext.ForceHardDeleteRange(permissions);
		}

		role.IsDeleted = true;
		role.DeletedAt = DateTime.UtcNow;
		role.UpdatedAt = DateTime.UtcNow;

		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new DeleteTenantRoleResult.Success(
			Role: roleAudit,
			DeletedRoleCount: 1
		);
	}

	public async Task<BulkRoleActionResult> BulkDeleteTenantRolesAsync(
		BulkDeleteTenantRolesArgs args,
		CancellationToken cancellationToken = default
	) {
		// Deduplicate caller input once so we evaluate each ID only one time and keep
		// deterministic succeeded/failed counts.
		var requestedRoleIds = args.RoleIds.Distinct().ToList();

		if (requestedRoleIds.Count == 0) {
			return new BulkRoleActionResult(
				SucceededCount: 0,
				FailedCount: 0,
				FailedItems: []
			);
		}

		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		try {
			var result = await this._BulkDeleteTenantRolesCoreAsync(
				requestedRoleIds,
				args.TenantId,
				cancellationToken
			);
			await transaction.CommitAsync(cancellationToken);
			return result;
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	private async Task<BulkRoleActionResult> _BulkDeleteTenantRolesCoreAsync(
		List<Guid> requestedRoleIds,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		var args = new BulkDeleteTenantRolesArgs(tenantId, requestedRoleIds);

		// TenantMembershipLockOrder step 3, batched: pin every candidate role in a
		// deterministic id order before reading them or their junction rows, so concurrent
		// assigns cannot re-link a role this batch is about to purge, and two concurrent
		// bulk deletes cannot deadlock.
		await TenantMembershipLockOrder.LockRoleRowsAsync(
			this._DbContext,
			requestedRoleIds,
			cancellationToken
		);

		// Resolve all matching tenant roles in one DB call; this lets us decide
		// exactly which requested IDs are invalid or protected.
		var roles = await (
			from p in this._DbContext.Role
			where p.TenantId == args.TenantId
				&& p.Scope == RoleScope.Tenant
				&& !p.IsDeleted
				&& p.Id != null
				&& requestedRoleIds.Contains(p.Id.Value)
			select p
		).ToListAsync(cancellationToken);

		var roleById = roles.ToDictionary(p => p.GetRequiredId());
		// Default and full-access tenant roles are never deleted here, so they must
		// appear in FailedItems with their reason — dropping them silently would make
		// "requested - failed" account them as succeeded.
		var (failedItems, deletableRoleIds) = BulkCandidatePartition.Partition(
			requestedRoleIds,
			roleById,
			BulkRoleDeletionErrors.NotFound,
			BulkRoleDeletionErrors.ForTenant,
			BulkRoleDeletionErrors.Item
		);

		if (deletableRoleIds.Count == 0) {
			return new BulkRoleActionResult(
				SucceededCount: 0,
				FailedCount: failedItems.Count,
				FailedItems: failedItems
			);
		}

		// TenantMembershipLockOrder step 5, batched — same rationale as the single-role path.
		var links = await TenantMembershipLockOrder.LockAndMaterializeLinksForRolesAsync(
			this._DbContext,
			deletableRoleIds,
			cancellationToken
		);

		if (links.Count > 0) {
			this._DbContext.ForceHardDeleteRange(links);
		}

		var permissions = await (
			from pp in this._DbContext.RolePermission
			where deletableRoleIds.Contains(pp.RoleId)
			select pp
		).ToListAsync(cancellationToken);

		if (permissions.Count > 0) {
			this._DbContext.ForceHardDeleteRange(permissions);
		}

		// Soft-delete the partition's candidates in-memory and persist once.
		var rolesToDelete = deletableRoleIds
			.Select(roleId => roleById[roleId])
			.ToList();

		foreach (var role in rolesToDelete) {
			role.IsDeleted = true;
			role.DeletedAt = DateTime.UtcNow;
			role.UpdatedAt = DateTime.UtcNow;
		}

		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new BulkRoleActionResult(
			SucceededCount: deletableRoleIds.Count,
			FailedCount: failedItems.Count,
			FailedItems: failedItems
		);
	}

	public async Task<SetTenantRolePermissionResult>
		SetTenantRolePermissionAsync(
			SetTenantRolePermissionArgs args,
			CancellationToken cancellationToken = default
		) {
		var role = await (
			from p in this._DbContext.Role
			where p.Id == args.RoleId
				&& p.Scope == RoleScope.Tenant
				&& p.TenantId == args.TenantId
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);

		if (role is null) {
			return new SetTenantRolePermissionResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new SetTenantRolePermissionResult.SystemRoleProtected();
		}

		var roleAudit = new TenantRoleAuditData(
			role.GetRequiredId(),
			role.Name,
			role.Description,
			role.IsDefault
		);

		var permissionExists = await (
			from p in this._DbContext.Permission
			where p.Key == args.PermissionKey
				&& !p.IsDeleted
				&& p.Scope == PermissionScope.Tenant
			select p.Key
		).AnyAsync(cancellationToken);

		if (!permissionExists) {
			return new SetTenantRolePermissionResult.PermissionNotFound();
		}

		var existing = await (
			from pp in this._DbContext.RolePermission
			where pp.RoleId == args.RoleId
				&& pp.PermissionKey == args.PermissionKey
			select pp
		).FirstOrDefaultAsync(cancellationToken);

		if (existing is null) {
			if (args.IsAssigned) {
				await this._DbContext.RolePermission.AddAsync(
					new RolePermission {
						RoleId = args.RoleId,
						PermissionKey = args.PermissionKey,
					},
					cancellationToken
				);

				await this._DbContext.SaveChangesAsync(cancellationToken);
				return new SetTenantRolePermissionResult.Success(
					roleAudit,
					Changed: true
				);
			}

			return new SetTenantRolePermissionResult.Success(
				roleAudit,
				Changed: false
			);
		}

		if (args.IsAssigned) {
			// Existing row already represents an active grant; repeated POST is idempotent.
			return new SetTenantRolePermissionResult.Success(
				roleAudit,
				Changed: false
			);
		}

		// DELETE removes the active grant. There is no inactive row to preserve because audit
		// logs are the history source for permission-assignment changes.
		this._DbContext.RolePermission.Remove(existing);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new SetTenantRolePermissionResult.Success(
			roleAudit,
			Changed: true
		);
	}

	public async Task<SetTenantRoleUserResult> SetTenantRoleUserAsync(
		SetTenantRoleUserArgs args,
		CancellationToken cancellationToken = default
	) {
		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		try {
			var (result, shouldCommit) = await this._SetTenantRoleUserCoreAsync(
				args,
				cancellationToken
			);

			if (shouldCommit) {
				await transaction.CommitAsync(cancellationToken);
			} else {
				// Guard rejections and the duplicate-race backstop still exit a transaction
				// that has taken row locks; release them explicitly rather than relying on
				// disposal.
				await transaction.RollbackAsync(cancellationToken);
			}

			return result;
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	/// <summary>
	/// Transactional body of <see cref="SetTenantRoleUserAsync"/>. Follows
	/// <see cref="TenantMembershipLockOrder"/>: lock the live role, then the live account,
	/// then read junction state. Returns the caller-visible result plus whether the transaction
	/// may be committed — the duplicate-race backstop reports success but must roll back,
	/// because PostgreSQL has already aborted the transaction.
	/// </summary>
	private async Task<(SetTenantRoleUserResult Result, bool ShouldCommit)>
		_SetTenantRoleUserCoreAsync(
			SetTenantRoleUserArgs args,
			CancellationToken cancellationToken
		) {
		// Lock order step 2, before the role and account locks below: the last-Owner count
		// needs the tenant row, and taking it after steps 3 and 4 inverts the order of the
		// tenant self-service role change (and of remove and suspend).
		await TenantMembershipLockOrder.LockTenantRowsAsync(
			this._DbContext,
			[args.TenantId],
			cancellationToken
		);

		// Lock order step 3. Locking with the liveness predicate (rather than reading live and
		// locking by id) is what makes the tenant/scope/soft-delete guards linearizable: a
		// role deleted while we waited yields no row here, so we cannot insert a junction
		// row under a role the delete path already purged.
		// A staff-scope role, another tenant's role and a deleted role are all
		// indistinguishable "not found", mirroring SetTenantRolePermissionAsync and avoiding
		// leaks about roles outside this tenant.
		var role = await TenantMembershipLockOrder.LockLiveTenantRoleAsync(
			this._DbContext,
			args.TenantId,
			args.RoleId,
			cancellationToken
		);

		if (role is null) {
			return (new SetTenantRoleUserResult.RoleNotFound(), false);
		}

		// Lock order step 4. Blocks cross-tenant assignment, and a membership removed while we
		// waited yields no row instead of a lock on a soft-deleted account.
		var member = await TenantMembershipLockOrder.LockLiveTenantAccountAsync(
			this._DbContext,
			args.TenantId,
			args.UserAccountId,
			cancellationToken
		);

		if (member is null) {
			return (new SetTenantRoleUserResult.MemberNotFound(), false);
		}

		var roleAudit = new TenantRoleAuditData(
			role.GetRequiredId(),
			role.Name,
			role.Description,
			role.IsDefault
		);

		var isMemberFullAccess = await (
			from uap in this._DbContext.UserAccountRole
			join p in this._DbContext.Role on uap.RoleId equals p.Id
			where uap.UserAccountId == args.UserAccountId
				&& p.IsFullAccess
				&& !p.IsDeleted
			select p.Id
		).AnyAsync(cancellationToken);

		var memberAudit = new TenantRoleMemberAuditData(
			member.GetRequiredId(),
			member.UserId,
			isMemberFullAccess
		);

		// Lock order step 5: both parents are pinned, so junction state read from here is
		// stable for the rest of the transaction.
		var existing = await (
			from uap in this._DbContext.UserAccountRole
			where uap.UserAccountId == args.UserAccountId
				&& uap.RoleId == args.RoleId
			select uap
		).FirstOrDefaultAsync(cancellationToken);

		return await this._UnassignTenantRoleUserAsync(
			args, existing, role, member, roleAudit, memberAudit, cancellationToken
		);
	}

	private async Task<(SetTenantRoleUserResult Result, bool ShouldCommit)>
		_UnassignTenantRoleUserAsync(
			SetTenantRoleUserArgs args,
			UserAccountRole? existing,
			Role role,
			UserAccount member,
			TenantRoleAuditData roleAudit,
			TenantRoleMemberAuditData memberAudit,
			CancellationToken cancellationToken
		) {
		if (existing is null) {
			// Unassigning something that is not assigned is a no-op success.
			return (
				new SetTenantRoleUserResult.Success(
					roleAudit,
					memberAudit,
					Changed: false
				),
				true
			);
		}

		if (role.IsFullAccess) {
			// Demoting the last owner would leave the tenant with nobody able to grant
			// access again. This replaces the removed account-level demotion guard: the role
			// unassign is now the only way to demote.
			// The tenant row is already locked (step 2, at the top of the core).
			if (await FullAccessRoleQueries.IsLastActiveTenantHolderAsync(
				this._DbContext,
				args.TenantId,
				member,
				cancellationToken
			)) {
				return (new SetTenantRoleUserResult.LastFullAccessRoleAssignment(), false);
			}
		}

		// Junction rows carry no soft-delete state; membership history lives in audit logs.
		// The audit entry is therefore added to this same SaveChanges: the row and its only
		// record must become durable together or not at all.
		this._DbContext.ForceHardDelete(existing);
		this._AddAuditEntry(
			args,
			RoleAuditActions.Tenant.Role.User.Unassigned,
			roleAudit,
			memberAudit
		);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return (
			new SetTenantRoleUserResult.Success(
				roleAudit,
				memberAudit,
				Changed: true
			),
			true
		);
	}

	public async Task<AssignTenantRoleUsersResult> AssignTenantRoleUsersAsync(
		AssignTenantRoleUsersArgs args,
		CancellationToken cancellationToken = default
	) {
		var requested = args.UserAccountIds.Distinct().ToList();

		// Two attempts: the account locks serialize every writer that takes them, but the
		// composite primary key stays the final authority on "assigned at most once". A lost
		// insert race aborts the whole transaction, so the second attempt re-reads and reports
		// the winner's link as already assigned. Any other failure is not ours to hide.
		for (var attempt = 0; ; attempt++) {
			await using var transaction = await this._DbContext.Database
				.BeginTransactionAsync(cancellationToken);
			try {
				var result = await this._AssignLockedAsync(args, requested, cancellationToken);
				if (result is AssignTenantRoleUsersResult.Success) {
					await transaction.CommitAsync(cancellationToken);
				} else {
					await transaction.RollbackAsync(cancellationToken);
				}

				return result;
			} catch (DbUpdateException ex)
				when (attempt == 0 && PostgresErrors.IsUniqueViolationOnTable(ex, "user_account_roles")) {
				await transaction.RollbackAsync(cancellationToken);
				this._DetachAddedEntries();
			} catch {
				// All or nothing: nobody is saved when anything unexpected happens.
				await transaction.RollbackAsync(cancellationToken);
				throw;
			}
		}
	}

	/// <summary>
	/// Lock order (<see cref="TenantMembershipLockOrder"/>): the organisation, the live role, then the live
	/// accounts in id order, then one read of what they hold, then one SaveChanges for every new
	/// link and its audit entry.
	/// </summary>
	private async Task<AssignTenantRoleUsersResult> _AssignLockedAsync(
		AssignTenantRoleUsersArgs args,
		List<Guid> requested,
		CancellationToken cancellationToken
	) {
		// Step 2, before the role: the organisation lock the owner checks of member removal and
		// suspension run under, so a role given here and such an act cannot cross.
		await TenantMembershipLockOrder.LockTenantRowsAsync(this._DbContext, [args.TenantId], cancellationToken);

		// A staff-scope role, another tenant's role and a deleted role are all
		// indistinguishable "not found", and a role deleted while we waited yields no row here.
		var role = await TenantMembershipLockOrder.LockLiveTenantRoleAsync(
			this._DbContext, args.TenantId, args.RoleId, cancellationToken
		);
		if (role is null) {
			return new AssignTenantRoleUsersResult.RoleNotFound();
		}

		var accounts = (await TenantMembershipLockOrder.LockLiveTenantAccountsAsync(
			this._DbContext, args.TenantId, requested, cancellationToken
		)).ToDictionary(account => account.GetRequiredId());
		var accountIds = accounts.Keys.ToList();

		// Only live roles count towards the cap: a link to a soft-deleted role grants nothing.
		var held = (await (
			from uap in this._DbContext.UserAccountRole
			join p in this._DbContext.Role on uap.RoleId equals p.Id
			where accountIds.Contains(uap.UserAccountId) && !p.IsDeleted
			select new { uap.UserAccountId, uap.RoleId, p.IsFullAccess }
		).ToListAsync(cancellationToken)).ToLookup(link => link.UserAccountId);

		var roleAudit = new TenantRoleAuditData(
			role.GetRequiredId(), role.Name, role.Description, role.IsDefault
		);
		var maxRolesPerUser = AppEnvironment.Instance.MAX_ROLES_PER_USER;
		var outcomes = new List<TenantRoleUserAssignOutcome>();

		foreach (var userAccountId in requested) {
			var status = TenantRoleUserAssignStatus.MemberNotFound;
			if (accounts.TryGetValue(userAccountId, out var member)) {
				var links = held[userAccountId].ToList();
				// Already assigned is checked before the cap: re-asserting never fails.
				status = links.Any(link => link.RoleId == args.RoleId)
					? TenantRoleUserAssignStatus.AlreadyAssigned
					: links.Count >= maxRolesPerUser
						? TenantRoleUserAssignStatus.MaxRolesPerUserExceeded
						: TenantRoleUserAssignStatus.Assigned;

				if (status == TenantRoleUserAssignStatus.Assigned) {
					await this._AddAssignmentAsync(
						args, roleAudit, member, links.Any(link => link.IsFullAccess), cancellationToken
					);
				}
			}

			outcomes.Add(new TenantRoleUserAssignOutcome(userAccountId, status));
		}

		_ = await this._DbContext.SaveChangesAsync(cancellationToken);

		return new AssignTenantRoleUsersResult.Success(roleAudit, outcomes);
	}

	private async Task _AddAssignmentAsync(
		AssignTenantRoleUsersArgs args,
		TenantRoleAuditData roleAudit,
		UserAccount member,
		bool isMemberFullAccess,
		CancellationToken cancellationToken
	) {
		_ = await this._DbContext.UserAccountRole.AddAsync(
			new UserAccountRole { UserAccountId = member.GetRequiredId(), RoleId = args.RoleId },
			cancellationToken
		);
		TenantRoleUserAudit.Add(
			this._DbContext,
			this._HttpContextAccessor,
			args.ActorUserId,
			args.TenantId,
			RoleAuditActions.Tenant.Role.User.Assigned,
			roleAudit,
			new TenantRoleMemberAuditData(member.GetRequiredId(), member.UserId, isMemberFullAccess)
		);
	}

	private void _DetachAddedEntries() {
		foreach (var entry in this._DbContext.ChangeTracker.Entries()
			.Where(e => e.State == EntityState.Added)
			.ToList()) {
			entry.State = EntityState.Detached;
		}
	}

	// Same SaveChanges, same transaction, as the junction mutation it records (see TenantRoleUserAudit).
	private void _AddAuditEntry(
		SetTenantRoleUserArgs args,
		string action,
		TenantRoleAuditData roleAudit,
		TenantRoleMemberAuditData memberAudit
	) {
		TenantRoleUserAudit.Add(
			this._DbContext,
			this._HttpContextAccessor,
			args.ActorUserId,
			args.TenantId,
			action,
			roleAudit,
			memberAudit
		);
	}

}
