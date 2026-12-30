using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Jobs;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Roles.Services;

public sealed record UpdateStaffRoleArgs(
	Guid RoleId,
	Guid ActorUserId,
	PatchField<string?> Name,
	PatchField<string?> Description,
	PatchField<string?> Icon,
	PatchField<string?> Tone
);

public abstract record UpdateStaffRoleResult {
	public sealed record Success(StaffRoleItem Role)
		: UpdateStaffRoleResult;
	public sealed record RoleNotFound : UpdateStaffRoleResult;
	public sealed record RoleNameExists(string Name) : UpdateStaffRoleResult;
	public sealed record SystemRoleProtected : UpdateStaffRoleResult;
}

public sealed record SetStaffRolePermissionArgs(
	Guid RoleId,
	Guid ActorUserId,
	string PermissionKey,
	bool IsAssigned
);

public abstract record SetStaffRolePermissionResult {
	public sealed record Success : SetStaffRolePermissionResult;
	public sealed record RoleNotFound : SetStaffRolePermissionResult;
	public sealed record PermissionNotFound : SetStaffRolePermissionResult;
	public sealed record SystemRoleProtected : SetStaffRolePermissionResult;
	public sealed record PermissionNotHeld : SetStaffRolePermissionResult;
}

public sealed record CreateStaffRoleArgs(
	string Name,
	string? Description,
	List<string> Permissions,
	List<string> Emails,
	Guid InvitedByUserId,
	string? Icon,
	string? Tone
);

public sealed record BulkDeleteStaffRolesArgs(
	IReadOnlyList<Guid> RoleIds
);

public sealed record DeleteStaffRoleArgs(
	Guid RoleId,
	Guid ActorUserId
);

public abstract record DeleteStaffRoleServiceResult {
	public sealed record Success(int DeletedRoleCount)
		: DeleteStaffRoleServiceResult;
	public sealed record RoleNotFound : DeleteStaffRoleServiceResult;
	public sealed record SystemRoleProtected : DeleteStaffRoleServiceResult;
}

/// <summary>
/// Discriminated union representing the result of creating a staff role.
/// </summary>
public abstract record CreateStaffRoleResult {
	/// <summary>
	/// Successful result containing the created role and operation statistics.
	/// </summary>
	public sealed record Success(
		Role Role,
		int PermissionsAssigned,
		int UsersAssigned,
		int InvitationsSent,
		List<(string Email, string Token)> InvitationTokens
	) : CreateStaffRoleResult;

	/// <summary>
	/// Error result when a role with the same name already exists.
	/// </summary>
	public sealed record RoleNameExists(string Name) : CreateStaffRoleResult;

	/// <summary>
	/// Error result when one or more permission keys are invalid.
	/// </summary>
	public sealed record InvalidPermissions(List<string> InvalidKeys) : CreateStaffRoleResult;

	/// <summary>
	/// Error result when duplicate emails are provided.
	/// </summary>
	public sealed record DuplicateEmails(List<string> Emails) : CreateStaffRoleResult;

	/// <summary>
	/// Error result when users already have tenant or project accounts.
	/// Staff roles can only be assigned to users without tenant/project accounts.
	/// </summary>
	public sealed record UsersWithConflictingAccounts(List<string> Emails) : CreateStaffRoleResult;

	/// <summary>
	/// Error result when no permissions are provided.
	/// At least one permission is required for staff roles.
	/// </summary>
	public sealed record NoPermissionsProvided : CreateStaffRoleResult;

	/// <summary>Error result when the caller does not hold every permission it gives.</summary>
	public sealed record PermissionsNotHeld : CreateStaffRoleResult;
}

public interface IStaffRoleAsStaffService {
	Task<UpdateStaffRoleResult> UpdateStaffRoleAsync(
		UpdateStaffRoleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<SetStaffRolePermissionResult> SetStaffRolePermissionAsync(
		SetStaffRolePermissionArgs args,
		CancellationToken cancellationToken = default
	);

	Task<CreateStaffRoleResult> CreateStaffRoleAsync(
		CreateStaffRoleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<DeleteStaffRoleServiceResult> DeleteStaffRoleAsync(
		DeleteStaffRoleArgs args,
		CancellationToken cancellationToken = default
	);
	// Bulk staff role deletion used by staff actions.
	Task<BulkRoleActionResult> BulkDeleteStaffRolesAsync(
		BulkDeleteStaffRolesArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class StaffRoleAsStaffService : IStaffRoleAsStaffService {
	private readonly AppDbContext _DbContext;
	private readonly ILogger<StaffRoleAsStaffService> _Logger;
	private readonly IJobEnqueuer _JobEnqueuer;
	private readonly IInvitationEmailOutboxSignal _OutboxSignal;
	private readonly IHttpContextAccessor _HttpContextAccessor;
	public StaffRoleAsStaffService(
		AppDbContext dbContext,
		ILogger<StaffRoleAsStaffService> logger,
		IJobEnqueuer jobEnqueuer,
		IInvitationEmailOutboxSignal outboxSignal,
		// Framework infrastructure, not a domain service: it stamps the ip/user-agent of
		// the audit rows written transactionally with each role change.
		IHttpContextAccessor httpContextAccessor
	) {
		this._DbContext = dbContext;
		this._Logger = logger;
		this._JobEnqueuer = jobEnqueuer;
		this._OutboxSignal = outboxSignal;
		this._HttpContextAccessor = httpContextAccessor;
	}

	public async Task<UpdateStaffRoleResult> UpdateStaffRoleAsync(
		UpdateStaffRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		var role = await (
			from p in this._DbContext.Role
			where p.Id == args.RoleId
				&& p.Scope == RoleScope.Staff
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);

		if (role is null) {
			return new UpdateStaffRoleResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new UpdateStaffRoleResult.SystemRoleProtected();
		}

		var previousName = role.Name;
		var previousDescription = role.Description;
		var previousIcon = role.Icon;
		var previousTone = role.Tone;

		if (args.Name.IsPresent) {
			var candidateName = args.Name.Value?.Trim();

			// Validation should prevent null/empty names. This is a post-validation guard.
			if (string.IsNullOrWhiteSpace(candidateName)) {
				throw new InvalidOperationException(
					"UpdateStaffRoleAsync received an invalid name. " +
					"Ensure endpoint validation ran before calling the service."
				);
			}

			var exists = await (
				from p in this._DbContext.Role
				where p.Scope == RoleScope.Staff
					&& !p.IsDeleted
					&& p.Id != args.RoleId
					&& p.Name == candidateName
				select p.Id
			).AnyAsync(cancellationToken);

			if (exists) {
				return new UpdateStaffRoleResult.RoleNameExists(candidateName);
			}

			role.Name = candidateName;
		}

		if (args.Description.IsPresent) {
			role.Description = args.Description.Value?.Trim();
		}

		if (args.Icon.IsPresent) {
			role.Icon = args.Icon.Value?.Trim();
		}

		if (args.Tone.IsPresent) {
			role.Tone = args.Tone.Value?.Trim();
		}

		// Same save as the edit it records: the audit row is the only history of a role
		// rename, since the row itself keeps no previous value.
		var changed = new Dictionary<string, object?>();
		RoleAudit.AddIfChanged(changed, "name", args.Name, previousName, role.Name);
		RoleAudit.AddIfChanged(
			changed, "description", args.Description, previousDescription, role.Description
		);
		RoleAudit.AddIfChanged(changed, "icon", args.Icon, previousIcon, role.Icon);
		RoleAudit.AddIfChanged(changed, "tone", args.Tone, previousTone, role.Tone);
		if (changed.Count > 0) {
			RoleAudit.Add(
				this._DbContext,
				this._HttpContextAccessor,
				args.ActorUserId,
				RoleAuditActions.Staff.Role.Updated,
				role.GetRequiredId(),
				new {
					RoleId = role.GetRequiredId(),
					RoleName = role.Name,
					ChangedFields = changed
				}
			);
		}

		await this._DbContext.SaveChangesAsync(cancellationToken);

		// Same response contract as tenant roles: count active membership rows only.
		var userAccountCount = await (
			from uap in this._DbContext.UserAccountRole
			where uap.RoleId == args.RoleId
			select uap.RoleId
		).CountAsync(cancellationToken);

		var updated = new StaffRoleItem {
			Id = role.GetRequiredId(),
			Name = role.Name,
			Description = role.Description,
			Icon = role.Icon,
			Tone = role.Tone,
			IsFullAccess = role.IsFullAccess,
			UserAccountCount = userAccountCount,
		};

		return new UpdateStaffRoleResult.Success(updated);
	}

	public async Task<SetStaffRolePermissionResult> SetStaffRolePermissionAsync(
		SetStaffRolePermissionArgs args,
		CancellationToken cancellationToken = default
	) {
		var role = await (
			from p in this._DbContext.Role
			where p.Id == args.RoleId
				&& p.Scope == RoleScope.Staff
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);

		if (role is null) {
			return new SetStaffRolePermissionResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new SetStaffRolePermissionResult.SystemRoleProtected();
		}

		var permissionExists = await (
			from p in this._DbContext.Permission
			where p.Key == args.PermissionKey
				&& !p.IsDeleted
				&& p.Scope == PermissionScope.Staff
			select p.Key
		).AnyAsync(cancellationToken);

		if (!permissionExists) {
			return new SetStaffRolePermissionResult.PermissionNotFound();
		}

		var existing = await (
			from pp in this._DbContext.RolePermission
			where pp.RoleId == args.RoleId
				&& pp.PermissionKey == args.PermissionKey
			select pp
		).FirstOrDefaultAsync(cancellationToken);

		if (existing is null) {
			if (args.IsAssigned) {
				// A caller gives only permissions they hold (a row already there gives nothing new).
				if (!await RoleAssignmentQueries.StaffHoldsPermissionsAsync(
					this._DbContext, args.ActorUserId, [args.PermissionKey]
				)) {
					return new SetStaffRolePermissionResult.PermissionNotHeld();
				}

				// First-time assignment: create the junction row.
				await this._DbContext.RolePermission.AddAsync(
					new RolePermission {
						RoleId = args.RoleId,
						PermissionKey = args.PermissionKey,
					},
					cancellationToken
				);
				RoleAudit.Add(
					this._DbContext,
					this._HttpContextAccessor,
					args.ActorUserId,
					RoleAuditActions.Staff.Role.Permissions.Assigned,
					role.GetRequiredId(),
					new {
						RoleId = role.GetRequiredId(),
						RoleName = role.Name,
						PermissionKey = args.PermissionKey
					}
				);

				await this._DbContext.SaveChangesAsync(cancellationToken);
			}

			// Unassigning a non-existent row is a no-op (idempotent).
			return new SetStaffRolePermissionResult.Success();
		}

		if (args.IsAssigned) {
			// Existing row already represents an active grant; repeated POST is idempotent.
			return new SetStaffRolePermissionResult.Success();
		}

		// DELETE removes the grant row so future POST can insert a fresh composite-key row.
		// The junction row carries no history: the audit entry, written by this same save,
		// is the only record that the permission was removed.
		this._DbContext.RolePermission.Remove(existing);
		RoleAudit.Add(
			this._DbContext,
			this._HttpContextAccessor,
			args.ActorUserId,
			RoleAuditActions.Staff.Role.Permissions.Unassigned,
			role.GetRequiredId(),
			new {
				RoleId = role.GetRequiredId(),
				RoleName = role.Name,
				PermissionKey = args.PermissionKey
			}
		);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new SetStaffRolePermissionResult.Success();
	}

	/// <summary>
	/// Creates a new staff role with permissions and user assignments.
	/// </summary>
	/// <param name="args">
	/// Name, optional description, permission keys to assign, emails to assign or invite,
	/// the inviting user ID, and optional icon and tone of the role
	/// </param>
	/// <param name="cancellationToken">Cancellation token</param>
	/// <returns>
	/// Success with statistics, or error result if validation fails
	/// </returns>
	public async Task<CreateStaffRoleResult> CreateStaffRoleAsync(
		CreateStaffRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		var permissions = args.Permissions;
		var invitedByUserId = args.InvitedByUserId;

		// Normalize and validate inputs. The conflict check and every write below use
		// this one list, so they cannot disagree on a padded or mixed-case address.
		var normalizedName = args.Name.Trim();
		var normalizedEmails = args.Emails
			.Select(e => e.ToCleanEmailAddress())
			.ToList();

		var invalidInput = await this._ValidateCreateStaffRoleInputAsync(
			normalizedName,
			permissions,
			normalizedEmails,
			cancellationToken
		);

		if (invalidInput is not null) {
			return invalidInput;
		}

		if (!await RoleAssignmentQueries.StaffHoldsPermissionsAsync(this._DbContext, invitedByUserId, permissions)) {
			return new CreateStaffRoleResult.PermissionsNotHeld();
		}

		// Begin transaction
		await using var transaction = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);

		try {
			// Create new staff role using factory method
			var role = Role.CreateStaffRole(
				normalizedName,
				args.Description?.Trim()
			);
			role.Icon = args.Icon?.Trim();
			role.Tone = args.Tone?.Trim();

			await this._DbContext.Role.AddAsync(role, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);
			// Role ID is now available

			var roleId = role.GetRequiredId();

			// Create RolePermission entities
			var rolePermissions = permissions
				.Select(permissionKey => new RolePermission {
					RoleId = roleId,
					PermissionKey = permissionKey
				})
				.ToList();

			if (rolePermissions.Count > 0) {
				await this._DbContext.RolePermission
					.AddRangeAsync(rolePermissions, cancellationToken);
			}

			// Batch fetch existing users
			var existingUsers = await (
				from u in this._DbContext.User
				where normalizedEmails.Contains(u.Email)
					&& !u.IsDeleted
				select u
			).ToListAsync(cancellationToken);

			// Identity mutex before the check: an acceptance of the same person holds it too.
			await TenantMembershipLockOrder.LockUserIdentityRowsAsync(
				this._DbContext, existingUsers.ConvertAll(user => user.GetRequiredId()), cancellationToken
			);
			// One scope type per user, and a suspended account still counts (AGENTS.md).
			// Checked inside the transaction on the same normalised e-mails as the writes.
			var conflictingEmails = await UserAccountQueries
				.FindEmailsWithTenantOrProjectAccountsAsync(
					this._DbContext,
					normalizedEmails,
					cancellationToken
				);

			if (conflictingEmails.Count > 0) {
				return new CreateStaffRoleResult.UsersWithConflictingAccounts(conflictingEmails);
			}

			var linkOutcome = await this._LinkUsersToRoleAsync(
				existingUsers,
				roleId,
				cancellationToken
			);

			var invitationTokens = await this._AddInvitationsForMissingEmailsAsync(
				normalizedEmails,
				existingUsers,
				roleId,
				invitedByUserId,
				cancellationToken
			);

			await this._EnqueueJoinedNotificationsAsync(
				linkOutcome.UserIdsToNotify,
				cancellationToken
			);

			// Save all changes
			await this._DbContext.SaveChangesAsync(cancellationToken);
			await transaction.CommitAsync(cancellationToken);
			this._OutboxSignal.Notify();

			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation(
					"Created staff role {RoleName} with {PermissionsCount} permissions, " +
					"{NewLinksCount} new user assignments, {ExistingLinksCount} existing links skipped, " +
					"{InvitationsCount} invitations sent",
					normalizedName,
					permissions.Count,
					linkOutcome.NewLinksCreated,
					linkOutcome.ExistingLinksSkipped,
					invitationTokens.Count
				);
			}

			return new CreateStaffRoleResult.Success(
				role,
				permissions.Count,
				linkOutcome.NewLinksCreated,
				invitationTokens.Count,
				invitationTokens
			);
		} catch (Exception ex) {
			await transaction.RollbackAsync(cancellationToken);
			if (this._Logger.IsEnabled(LogLevel.Error)) {
				this._Logger.LogError(ex, "Failed to create staff role {RoleName}", normalizedName);
			}
			throw;
		}
	}

	private readonly record struct StaffRoleLinkOutcome(
		int NewLinksCreated,
		int ExistingLinksSkipped,
		List<Guid> UserIdsToNotify
	);

	/// <summary>
	/// Returns the first validation failure of a staff role creation, or null when the input is valid.
	/// </summary>
	private async Task<CreateStaffRoleResult?> _ValidateCreateStaffRoleInputAsync(
		string normalizedName,
		List<string> permissions,
		List<string> normalizedEmails,
		CancellationToken cancellationToken
	) {
		// CRITICAL: Business rule - at least one permission is required
		if (permissions.Count == 0) {
			return new CreateStaffRoleResult.NoPermissionsProvided();
		}

		// Check for duplicate emails in input
		var duplicateEmails = normalizedEmails
			.GroupBy(e => e)
			.Where(g => g.Count() > 1)
			.Select(g => g.Key)
			.ToList();

		if (duplicateEmails.Count > 0) {
			return new CreateStaffRoleResult.DuplicateEmails(duplicateEmails);
		}

		// Check if role name already exists
		var roleExists = await (
			from p in this._DbContext.Role
			where p.Scope == RoleScope.Staff
				&& p.Name == normalizedName
			select p
		).AnyAsync(cancellationToken);

		if (roleExists) {
			return new CreateStaffRoleResult.RoleNameExists(normalizedName);
		}

		// Validate all permissions exist AND are Staff-scoped
		var validPermissionKeys = await (
			from p in this._DbContext.Permission
			where permissions.Contains(p.Key)
				&& p.Scope == PermissionScope.Staff
			select p.Key
		).ToListAsync(cancellationToken);

		var invalidPermissions = permissions
			.Except(validPermissionKeys)
			.ToList();

		return invalidPermissions.Count > 0
			? new CreateStaffRoleResult.InvalidPermissions(invalidPermissions)
			: null;
	}

	/// <summary>
	/// Gives every existing user a staff account (created in one batch when missing) and
	/// links it to the role, skipping links that already exist.
	/// </summary>
	private async Task<StaffRoleLinkOutcome> _LinkUsersToRoleAsync(
		List<User> existingUsers,
		Guid roleId,
		CancellationToken cancellationToken
	) {
		var existingUserIds = existingUsers.Select(u => u.GetRequiredId()).ToList();

		// Batch fetch existing staff accounts for these users
		var existingStaffAccounts = await (
			from ua in this._DbContext.UserAccount
			where existingUserIds.Contains(ua.UserId)
				&& ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
			select ua
		).ToListAsync(cancellationToken);

		var usersWithStaffAccounts = existingStaffAccounts
			.Select(ua => ua.UserId)
			.ToHashSet();

		// CRITICAL: Batch fetch existing UserAccountRole links to prevent duplicates
		var existingStaffAccountIds = existingStaffAccounts
			.Select(ua => ua.GetRequiredId())
			.ToList();

		var accountsAlreadyLinked = (await (
			from uap in this._DbContext.UserAccountRole
			where existingStaffAccountIds.Contains(uap.UserAccountId)
				&& uap.RoleId == roleId
			select uap.UserAccountId
		).ToListAsync(cancellationToken)).ToHashSet();

		// PERFORMANCE OPTIMIZATION: Batch create UserAccounts to avoid multiple SaveChanges
		var newUserAccountsMap = await this._CreateMissingStaffAccountsAsync(
			existingUsers.Where(u => !usersWithStaffAccounts.Contains(u.GetRequiredId())).ToList(),
			cancellationToken
		);

		var newUserAccountRoles = new List<UserAccountRole>();
		var existingLinksSkipped = 0;
		var userIdsToNotify = new List<Guid>();

		foreach (var user in existingUsers) {
			var userId = user.GetRequiredId();
			Guid accountId;

			if (newUserAccountsMap.TryGetValue(userId, out var newAccount)) {
				// User just got a new staff account
				accountId = newAccount.GetRequiredId();
			} else {
				// User has existing staff account
				accountId = existingStaffAccounts
					.First(ua => ua.UserId == userId)
					.GetRequiredId();

				// CRITICAL: Only create link if it doesn't already exist
				if (accountsAlreadyLinked.Contains(accountId)) {
					existingLinksSkipped++;
					continue;
				}
			}

			userIdsToNotify.Add(userId);
			newUserAccountRoles.Add(new UserAccountRole {
				UserAccountId = accountId,
				RoleId = roleId
			});
		}

		// Batch insert all UserAccountRole links
		if (newUserAccountRoles.Count > 0) {
			await this._DbContext.UserAccountRole
				.AddRangeAsync(newUserAccountRoles, cancellationToken);
		}

		return new StaffRoleLinkOutcome(newUserAccountRoles.Count, existingLinksSkipped, userIdsToNotify);
	}

	private async Task<Dictionary<Guid, UserAccount>> _CreateMissingStaffAccountsAsync(
		List<User> usersNeedingStaffAccounts,
		CancellationToken cancellationToken
	) {
		var newUserAccountsMap = usersNeedingStaffAccounts.ToDictionary(
			user => user.GetRequiredId(),
			user => UserAccount.CreateStaffAccount(user.GetRequiredId())
		);

		if (newUserAccountsMap.Count > 0) {
			await this._DbContext.UserAccount.AddRangeAsync(newUserAccountsMap.Values, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);
			// All UserAccount IDs are now available
		}

		return newUserAccountsMap;
	}

	/// <summary>
	/// Issues a staff invitation (and its durable e-mail outbox row) for each e-mail that has
	/// no user yet and no existing staff invitation. Returns the issued (email, token) pairs.
	/// </summary>
	private async Task<List<(string Email, string Token)>> _AddInvitationsForMissingEmailsAsync(
		List<string> normalizedEmails,
		List<User> existingUsers,
		Guid roleId,
		Guid invitedByUserId,
		CancellationToken cancellationToken
	) {
		var existingUserEmails = existingUsers
			.Select(u => u.Email.ToLowerInvariant())
			.ToHashSet();

		// Identify missing emails (need invitations)
		var missingEmails = normalizedEmails
			.Except(existingUserEmails)
			.ToList();

		// Check for existing pending invitations
		var now = DateTime.UtcNow;
		var existingInvitations = await this._DbContext.Invitation
			.Where(Invitation.IsOpen(now))
			.Where(i => missingEmails.Contains(i.Email) && i.Scope == InvitationScope.Staff)
			.Select(i => i.Email.ToLowerInvariant())
			.ToListAsync(cancellationToken);

		// Filter out emails with pending invitations
		var emailsNeedingInvitations = missingEmails
			.Except(existingInvitations)
			.ToList();

		var invitationTokens = new List<(string Email, string Token)>();
		var newInvitations = new List<Invitation>();

		foreach (var email in emailsNeedingInvitations) {
			var invitation = Invitation.IssueForStaff(
				email,
				new List<Guid> { roleId },
				invitedByUserId,
				now
			);

			newInvitations.Add(invitation);
			invitationTokens.Add((email, invitation.Token));

			// Durable delivery record written in the same SaveChanges/transaction
			// as the invitation, delivered out-of-band by
			// InvitationEmailOutboxDispatcher — this path previously sent via a
			// request-scoped Task.Run with no durable record, so an aborted
			// request or process restart silently lost the invitation email
			// while the role-creation response still claimed it was sent
			// (round-6 API F4).
			var outboxRow = InvitationEmailOutbox.CreateStaffInvitation(email, invitation.Token);
			outboxRow.Invitation = invitation;
			await this._DbContext.InvitationEmailOutbox.AddAsync(outboxRow, cancellationToken);
		}

		if (newInvitations.Count > 0) {
			await this._DbContext.Invitation
				.AddRangeAsync(newInvitations, cancellationToken);
		}

		return invitationTokens;
	}

	// #291: one durable joined-staff notification job per EXISTING-user
	// recipient, enqueued INSIDE the domain transaction: a rolled-back role
	// creation takes its notifications with it, and a committed one always
	// carries durable delivery rows — properties the request-scoped Task.Run
	// this replaced never had.
	private async Task _EnqueueJoinedNotificationsAsync(
		List<Guid> userIdsToNotify,
		CancellationToken cancellationToken
	) {
		foreach (var notifyUserId in userIdsToNotify) {
			await this._JobEnqueuer.EnqueueAsync(
				StaffRoleEmailJobs.StaffJoinedNotificationV1,
				new StaffJoinedNotificationEmailPayload { UserId = notifyUserId },
				cancellationToken: cancellationToken
			);
		}
	}

	public async Task<DeleteStaffRoleServiceResult> DeleteStaffRoleAsync(
		DeleteStaffRoleArgs args,
		CancellationToken cancellationToken = default
	) {
		// This is a staff-only route: treat missing/non-staff roles as not found.
		var role = await (
			from p in this._DbContext.Role
			where p.Id == args.RoleId
				&& p.Scope == RoleScope.Staff
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);

		if (role is null) {
			return new DeleteStaffRoleServiceResult.RoleNotFound();
		}

		if (role.IsFullAccess) {
			return new DeleteStaffRoleServiceResult.SystemRoleProtected();
		}

		// Soft-delete the role (repo convention).
		// We also hard-delete the junction rows so that:
		// - the role stops contributing to UserAccountCount immediately, and
		// - re-creating links later can't conflict with unique constraints.
		var roleIdValue = role.GetRequiredId();

		var links = await (
			from uap in this._DbContext.UserAccountRole
			where uap.RoleId == roleIdValue
			select uap
		).ToListAsync(cancellationToken);

		if (links.Count > 0) {
			this._DbContext.ForceHardDeleteRange(links);
		}

		var permissions = await (
			from pp in this._DbContext.RolePermission
			where pp.RoleId == roleIdValue
			select pp
		).ToListAsync(cancellationToken);

		if (permissions.Count > 0) {
			this._DbContext.ForceHardDeleteRange(permissions);
		}

		role.IsDeleted = true;
		role.DeletedAt = DateTime.UtcNow;
		role.UpdatedAt = DateTime.UtcNow;

		// Pre-delete snapshot: the row is soft-deleted and its junction rows disappear in
		// this same save, so the audit entry is the only remaining account of the role.
		// The member ids are listed: the count alone does not say who lost the role.
		RoleAudit.Add(
			this._DbContext,
			this._HttpContextAccessor,
			args.ActorUserId,
			RoleAuditActions.Staff.Role.Deleted,
			roleIdValue,
			new {
				RoleId = roleIdValue,
				RoleName = role.Name,
				RemovedUserAccountIds = links.Select(link => link.UserAccountId).ToArray(),
				RemovedMemberLinks = links.Count,
				RemovedPermissionLinks = permissions.Count
			}
		);

		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new DeleteStaffRoleServiceResult.Success(DeletedRoleCount: 1);
	}

	public async Task<BulkRoleActionResult> BulkDeleteStaffRolesAsync(
		BulkDeleteStaffRolesArgs args,
		CancellationToken cancellationToken = default
	) {
		// Deduplicate caller input first to avoid duplicate work and duplicate
		// failed/succeeded accounting for repeated IDs.
		var requestedRoleIds = args.RoleIds.Distinct().ToList();

		if (requestedRoleIds.Count == 0) {
			return new BulkRoleActionResult(
				SucceededCount: 0,
				FailedCount: 0,
				FailedItems: []
			);
		}

		// Load candidate staff roles once, then evaluate each requested ID without
		// issuing a per-role delete request.
		var roles = await (
			from p in this._DbContext.Role
			where p.Scope == RoleScope.Staff
				&& !p.IsDeleted
				&& p.Id != null
				&& requestedRoleIds.Contains(p.Id.Value)
			select p
		).ToListAsync(cancellationToken);

		var roleById = roles.ToDictionary(p => p.GetRequiredId());
		// A default or full-access staff role is never deleted here, so it must
		// appear in FailedItems with its reason — dropping it silently would make
		// "requested - failed" account it as succeeded.
		var (failedItems, deletableRoleIds) = BulkCandidatePartition.Partition(
			requestedRoleIds,
			roleById,
			BulkRoleDeletionErrors.NotFound,
			BulkRoleDeletionErrors.ForStaff,
			BulkRoleDeletionErrors.Item
		);

		// Drop protected roles from the delete list before touching joins or row state.
		if (deletableRoleIds.Count == 0) {
			return new BulkRoleActionResult(
				SucceededCount: 0,
				FailedCount: failedItems.Count,
				FailedItems: failedItems
			);
		}

		var links = await (
			from uap in this._DbContext.UserAccountRole
			where deletableRoleIds.Contains(uap.RoleId)
			select uap
		).ToListAsync(cancellationToken);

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

}
