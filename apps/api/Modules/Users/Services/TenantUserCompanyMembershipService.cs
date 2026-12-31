using System.Text.Json.Serialization;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public sealed record TenantUserCompanyIdsArgs(
	Guid UserId,
	IReadOnlyCollection<Guid> TenantIds,
	RoleAssignmentActor Actor
);

public sealed record AssignTenantUserCompaniesArgs(
	Guid UserId,
	IReadOnlyCollection<Guid> TenantIds
);

public sealed record TenantUserCompanyBulkActionFailedItem(
	Guid TenantId,
	string Error,
	string? TranslationKey = null,
	int? Limit = null,
	string? TenantName = null
);

public sealed record TenantUserCompanyBulkActionResult(
	int SucceededCount,
	int FailedCount,
	List<TenantUserCompanyBulkActionFailedItem> FailedItems,
	// Open invitations of the person that linking replaced; the handler writes their revoke audit.
	// Not part of the public answer of the four actions.
	[property: JsonIgnore] List<Guid>? RevokedInvitationIds = null
);

/// <summary>What linking one organisation did: the refusal, or the invitations it revoked.</summary>
internal sealed record LinkTenantAccountOutcome(
	TenantUserCompanyBulkActionFailedItem? Failure,
	List<Guid> RevokedInvitationIds
);


public interface ITenantUserCompanyMembershipService {
	Task<TenantUserCompanyBulkActionResult> AssignTenantUserCompaniesForStaffAsync(
		AssignTenantUserCompaniesArgs args,
		CancellationToken cancellationToken = default
	);
	Task<TenantUserCompanyBulkActionResult> BulkRemoveTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	);
	Task<TenantUserCompanyBulkActionResult> BulkSuspendTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	);
	Task<TenantUserCompanyBulkActionResult>
	BulkReactivateTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public class TenantUserCompanyMembershipService : ITenantUserCompanyMembershipService {

	private readonly AppDbContext _DbContext;

	public TenantUserCompanyMembershipService(
		AppDbContext dbContext,
		ILogger<TenantUserCompanyMembershipService> logger
	) {
		this._DbContext = dbContext;
		_ = logger;
	}

	public async Task<TenantUserCompanyBulkActionResult>
	AssignTenantUserCompaniesForStaffAsync(
		AssignTenantUserCompaniesArgs args,
		CancellationToken cancellationToken = default
	) {
		var tenantIds = args.TenantIds.Distinct().ToList();
		var failedItems = new List<TenantUserCompanyBulkActionFailedItem>();
		var revokedInvitationIds = new List<Guid>();
		var succeededCount = 0;

		var identityError = await this._GetTenantUserIdentityAssignmentErrorAsync(
			args.UserId,
			cancellationToken
		);

		if (identityError is not null) {
			return TenantUserCompanyMembershipService._BuildTenantUserCompanyBulkFailure(
				tenantIds,
				identityError.Value.Error,
				identityError.Value.Key
			);
		}

		foreach (var tenantId in tenantIds) {
			var tenantName = await (
				from tenant in this._DbContext.Tenant.AsNoTracking()
				where tenant.Id == tenantId
					&& !tenant.IsDeleted
				select tenant.Name
			).FirstOrDefaultAsync(cancellationToken);

			if (tenantName is null) {
				failedItems.Add(
					new TenantUserCompanyBulkActionFailedItem(
						tenantId,
						"Tenant not found",
						ResponseKeys.TenantNotFound.Value
					)
				);
				continue;
			}

			var outcome = await this._LinkTenantAccountAsync(
				args.UserId, tenantId, tenantName, cancellationToken
			);
			if (outcome.Failure is not null) {
				failedItems.Add(outcome.Failure);
				continue;
			}

			revokedInvitationIds.AddRange(outcome.RevokedInvitationIds);

			succeededCount++;
		}

		return new TenantUserCompanyBulkActionResult(
			SucceededCount: succeededCount,
			FailedCount: failedItems.Count,
			FailedItems: failedItems,
			RevokedInvitationIds: revokedInvitationIds
		);
	}

	// What the person's accounts allow: a refusal, or the removed account to restore (null when
	// there is none). Call it with the identity row locked, or the answer may already be stale.
	private async Task<(TenantUserCompanyBulkActionFailedItem? Refusal, UserAccount? RemovedAccount)>
	_ReadLinkTargetAsync(
		Guid userId,
		Guid tenantId,
		string tenantName,
		CancellationToken cancellationToken
	) {
		var identityError = await this._GetTenantUserIdentityAssignmentErrorAsync(
			userId, cancellationToken
		);
		if (identityError is not null) {
			return (
				new TenantUserCompanyBulkActionFailedItem(
					tenantId,
					identityError.Value.Error,
					identityError.Value.Key
				),
				null
			);
		}

		// The live account first: a person can also have a removed one in the same tenant.
		var existingAccount = await (
			from account in this._DbContext.UserAccount.IgnoreQueryFilters()
			where account.UserId == userId
				&& account.TenantId == tenantId
				&& account.Scope == AccountScope.Tenant
				&& account.ProjectId == null
			orderby account.IsDeleted
			select account
		).FirstOrDefaultAsync(cancellationToken);

		if (existingAccount is null || existingAccount.IsDeleted) {
			return (null, existingAccount);
		}

		return (
			new TenantUserCompanyBulkActionFailedItem(
				tenantId,
				"Already assigned",
				ResponseKeys.UserAlreadyMemberOfTenant.Value,
				TenantName: tenantName
			),
			null
		);
	}

	// Links or restores the account; refused when the person's accounts forbid it or the tenant has
	// no room. The person's own open invitations do not count against them and are revoked in the
	// same transaction.
	private async Task<LinkTenantAccountOutcome> _LinkTenantAccountAsync(
		Guid userId,
		Guid tenantId,
		string tenantName,
		CancellationToken cancellationToken
	) {
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(
				cancellationToken
			);

		var now = DateTime.UtcNow;
		try {
			// TenantMembershipLockOrder step 1: this path creates or restores a membership
			// for an identity that already exists, so it can widen the tenant set another
			// operation is guarding for that identity — specifically global suspension,
			// whose last-admin guard covers only the tenants it enumerated. Taking the
			// identity mutex orders this "add an admin" against that "reduce the active
			// admin count" instead of letting it slip in behind the enumeration.
			await TenantMembershipLockOrder.LockUserIdentityRowsAsync(
				this._DbContext,
				[userId],
				cancellationToken
			);

			var (refusal, tenantAccount) = await this._ReadLinkTargetAsync(
				userId, tenantId, tenantName, cancellationToken
			);
			if (refusal is not null) {
				await transaction.RollbackAsync(cancellationToken);
				return new LinkTenantAccountOutcome(refusal, []);
			}

			var isRestoringRemovedAccount = tenantAccount is not null;

			// Step 2 (tenant row lock, held to commit): the last place goes to one request.
			var email = await this._DbContext.User
				.Where(user => user.Id == userId)
				.Select(user => user.Email)
				.SingleAsync(cancellationToken);
			var seats = await TenantSeats.LockAndCheckRoomForAsync(
				this._DbContext, tenantId, 1, cancellationToken, email
			);
			if (!seats.HasRoom) {
				await transaction.RollbackAsync(cancellationToken);
				return new LinkTenantAccountOutcome(
					new TenantUserCompanyBulkActionFailedItem(
						tenantId,
						TenantSeats.LimitReachedMessage(seats.Limit),
						ResponseKeys.TenantSeatLimitReached.Value,
						seats.Limit,
						tenantName
					),
					[]
				);
			}

			// Step 3, before the account and its links.
			var defaultRole = await this._GetOrCreateDefaultTenantRoleAsync(tenantId, cancellationToken);
			var defaultRoleId = defaultRole.GetRequiredId();
			await TenantMembershipLockOrder.LockRoleRowsAsync(
				this._DbContext, [defaultRoleId], cancellationToken
			);

			var revokedInvitationIds = await InvitationStatusTransitions.RevokeOpenForTenantEmailAsync(
				this._DbContext, tenantId, email, now, cancellationToken
			);

			if (tenantAccount is null) {
				tenantAccount = UserAccount.CreateTenantAccount(
					userId,
					tenantId
				);
				tenantAccount.ValidateAccountType();
				await this._DbContext.UserAccount.AddAsync(
					tenantAccount,
					cancellationToken
				);
			} else {
				tenantAccount.IsDeleted = false;
				tenantAccount.DeletedAt = null;
				tenantAccount.Status = AccountStatus.Active;
				tenantAccount.UpdatedAt = now;
				tenantAccount.ValidateAccountType();
			}

			await this._DbContext.SaveChangesAsync(cancellationToken);
			if (isRestoringRemovedAccount) {
				// Removed memberships may still have old role links. Purge
				// them before adding the tenant default role so reassignment
				// cannot resurrect stale permissions.
				await TenantUserMembershipOperations
					.RemoveUserAccountRoleLinksAsync(
					this._DbContext,
					tenantAccount.GetRequiredId(),
					cancellationToken
				);
				await this._DbContext.SaveChangesAsync(cancellationToken);
			}

			await this._AssignDefaultRoleToTenantAccountAsync(
				tenantAccount,
				defaultRoleId,
				cancellationToken
			);
			await transaction.CommitAsync(cancellationToken);
			return new LinkTenantAccountOutcome(null, revokedInvitationIds);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}
	}

	public Task<TenantUserCompanyBulkActionResult>
	BulkRemoveTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyMembershipService.BulkOverTenantsAsync(
			args.UserId,
			args.TenantIds,
			operation: async (tenantId, userId, token) => {
				var result =
					await TenantUserMembershipOperations.RemoveUserFromTenantAsync(
						this._DbContext,
						new TenantMemberActionArgs(tenantId, userId, args.Actor),
						token
					);

				return result is RemoveUserFromTenantResult.Success
					? null
					: TenantUserCompanyMembershipService
						._GetRemoveTenantUserCompanyError(result);
			},
			cancellationToken: cancellationToken
		);
	}

	public Task<TenantUserCompanyBulkActionResult>
	BulkSuspendTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyMembershipService.BulkOverTenantsAsync(
			args.UserId,
			args.TenantIds,
			operation: async (tenantId, userId, token) => {
				var result =
					await TenantUserMembershipOperations.SuspendTenantUserAsync(
						this._DbContext,
						new TenantMemberActionArgs(tenantId, userId, args.Actor),
						token
					);

				return result is SuspendTenantUserResult.Success
					? null
					: TenantUserCompanyMembershipService
						._GetSuspendTenantUserCompanyError(result);
			},
			cancellationToken: cancellationToken
		);
	}

	public Task<TenantUserCompanyBulkActionResult>
	BulkReactivateTenantUserCompaniesForStaffAsync(
		TenantUserCompanyIdsArgs args,
		CancellationToken cancellationToken = default
	) {
		return TenantUserCompanyMembershipService.BulkOverTenantsAsync(
			args.UserId,
			args.TenantIds,
			operation: async (tenantId, userId, token) => {
				var result =
					await TenantUserMembershipOperations.ReactivateTenantUserAsync(
						this._DbContext,
						new TenantMemberActionArgs(tenantId, userId, args.Actor),
						token
					);

				return result is ReactivateTenantUserResult.Success
					? null
					: TenantUserCompanyMembershipService
						._GetReactivateTenantUserCompanyError(result);
			},
			cancellationToken: cancellationToken
		);
	}

	internal static async Task<TenantUserCompanyBulkActionResult> BulkOverTenantsAsync(
		Guid userId,
		IReadOnlyCollection<Guid> tenantIds,
		Func<Guid, Guid, CancellationToken, Task<string?>> operation,
		CancellationToken cancellationToken
	) {
		var failedItems = new List<TenantUserCompanyBulkActionFailedItem>();
		var succeededCount = 0;

		foreach (var tenantId in tenantIds.Distinct()) {
			var error = await operation(
				tenantId,
				userId,
				cancellationToken
			);

			if (error is null) {
				succeededCount++;
				continue;
			}

			failedItems.Add(
				new TenantUserCompanyBulkActionFailedItem(tenantId, error)
			);
		}

		return new TenantUserCompanyBulkActionResult(
			SucceededCount: succeededCount,
			FailedCount: failedItems.Count,
			FailedItems: failedItems
		);
	}

	private async Task<(string Error, string Key)?> _GetTenantUserIdentityAssignmentErrorAsync(
		Guid userId,
		CancellationToken cancellationToken
	) {
		var userExists = await (
			from user in this._DbContext.User.AsNoTracking()
			where user.Id == userId
				&& !user.IsDeleted
			select user.Id
		).AnyAsync(cancellationToken);

		if (!userExists) {
			return ("Tenant user not found", ResponseKeys.UserNotFound.Value);
		}

		var hasTenantIdentity = await (
			from account in this._DbContext.UserAccount.IgnoreQueryFilters()
			where account.UserId == userId
				&& account.Scope == AccountScope.Tenant
			select account.Id
		).AnyAsync(cancellationToken);

		if (!hasTenantIdentity) {
			return ("Tenant user not found", ResponseKeys.UserNotFound.Value);
		}

		var hasStaffAccount = await (
			from account in this._DbContext.UserAccount.AsNoTracking()
			where account.UserId == userId
				&& account.Scope == AccountScope.Staff
				&& !account.IsDeleted
			select account.Id
		).AnyAsync(cancellationToken);

		if (hasStaffAccount) {
			return ("User has a staff account", ResponseKeys.UserHasStaffAccount.Value);
		}

		return null;
	}

	private static TenantUserCompanyBulkActionResult
	_BuildTenantUserCompanyBulkFailure(
		IReadOnlyCollection<Guid> tenantIds,
		string error,
		string? translationKey = null
	) {
		var failedItems = tenantIds
			.Select(tenantId => new TenantUserCompanyBulkActionFailedItem(
				tenantId,
				error,
				translationKey
			))
			.ToList();

		return new TenantUserCompanyBulkActionResult(
			SucceededCount: 0,
			FailedCount: failedItems.Count,
			FailedItems: failedItems
		);
	}

	private async Task _AssignDefaultRoleToTenantAccountAsync(
		UserAccount account,
		Guid roleId,
		CancellationToken cancellationToken
	) {
		var accountId = account.GetRequiredId();

		var linkExists = await (
			from link in this._DbContext.UserAccountRole
			where link.UserAccountId == accountId
				&& link.RoleId == roleId
			select link
		).AnyAsync(cancellationToken);

		if (linkExists) {
			return;
		}

		await this._DbContext.UserAccountRole.AddAsync(
			new UserAccountRole {
				UserAccountId = accountId,
				RoleId = roleId,
			},
			cancellationToken
		);
		await this._DbContext.SaveChangesAsync(cancellationToken);
	}

	private async Task<Role> _GetOrCreateDefaultTenantRoleAsync(
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		var defaultRole = await (
			from role in this._DbContext.Role
			where role.Scope == RoleScope.Tenant
				&& role.TenantId == tenantId
				&& role.IsDefault
				&& !role.IsDeleted
			select role
		).FirstOrDefaultAsync(cancellationToken);

		if (defaultRole is not null) {
			return defaultRole;
		}

		defaultRole = Role.CreateTenantRole(
			tenantId,
			name: SystemRoleNames.TenantDefault,
			description: "Default role with no permissions",
			isDefault: true
		);

		var savedRole = await this._DbContext.Role.AddAsync(
			defaultRole,
			cancellationToken
		);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return savedRole.Entity;
	}

	private static string _GetRemoveTenantUserCompanyError(
		RemoveUserFromTenantResult result
	) {
		return result switch {
			RemoveUserFromTenantResult.NotFound => "User not found in tenant",
			RemoveUserFromTenantResult.ActorNotFullAccess => ResponseKeys.CannotActOnOwner.Value,
			RemoveUserFromTenantResult.CannotRemoveLastAdmin =>
				"Cannot remove the last admin from the tenant",
			_ => "Failed to remove user from tenant",
		};
	}

	private static string _GetSuspendTenantUserCompanyError(
		SuspendTenantUserResult result
	) {
		return result switch {
			SuspendTenantUserResult.NotFound => "User not found in tenant",
			SuspendTenantUserResult.ActorNotFullAccess => ResponseKeys.CannotActOnOwner.Value,
			SuspendTenantUserResult.AlreadySuspended => "Already suspended",
			SuspendTenantUserResult.CannotSuspendLastAdmin =>
				"Cannot suspend the last admin from the tenant",
			_ => "Failed to suspend user in tenant",
		};
	}

	private static string _GetReactivateTenantUserCompanyError(
		ReactivateTenantUserResult result
	) {
		return result switch {
			ReactivateTenantUserResult.NotFound => "User not found in tenant",
			ReactivateTenantUserResult.ActorNotFullAccess => ResponseKeys.CannotActOnOwner.Value,
			ReactivateTenantUserResult.NotSuspended => "User is not suspended",
			_ => "Failed to reactivate user in tenant",
		};
	}

}
