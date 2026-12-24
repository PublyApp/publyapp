using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.Invitations.Services;

public sealed record AcceptStaffInvitationArgs(
	Invitation Invitation,
	string FirstName,
	string LastName,
	string PasswordHash
);

public sealed record AcceptTenantInvitationArgs(
	Invitation Invitation,
	string FirstName,
	string LastName,
	string PasswordHash
);

public interface IInvitationAcceptanceService {
	Task<UserEntity> AcceptStaffInvitationAsync(
		AcceptStaffInvitationArgs args,
		CancellationToken cancellationToken = default);

	Task<UserEntity> AcceptTenantInvitationAsync(
		AcceptTenantInvitationArgs args,
		CancellationToken cancellationToken = default);

	Task<UserEntity> AcceptTenantInvitationForExistingUserAsync(
		Invitation invitation,
		Guid userId,
		CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public sealed class InvitationAcceptanceService : IInvitationAcceptanceService {
	private readonly AppDbContext _DbContext;
	private readonly ILogger<InvitationAcceptanceService> _Logger;

	public InvitationAcceptanceService(AppDbContext dbContext, ILogger<InvitationAcceptanceService> logger) {
		this._DbContext = dbContext;
		this._Logger = logger;
	}

	public async Task<UserEntity> AcceptStaffInvitationAsync(
		AcceptStaffInvitationArgs args,
		CancellationToken cancellationToken = default
	) {
		var invitation = args.Invitation;
		var firstName = args.FirstName;
		var lastName = args.LastName;
		var passwordHash = args.PasswordHash;
		await using var tx = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);
		try {
			await InvitationStatusTransitions.AcceptPendingOrThrowAsync(
				this._DbContext,
				invitation.GetRequiredId(),
				DateTime.UtcNow,
				cancellationToken
			);

			// Create user
			var user = new UserEntity {
				Email = invitation.Email,
				Password = passwordHash,
				FirstName = firstName,
				LastName = lastName,
				Status = UserStatus.Active,
				IsVerified = true
			};
			await this._DbContext.User.AddAsync(user, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);

			// Create staff account
			var account = UserAccount.CreateStaffAccount(user.GetRequiredId());
			await this._DbContext.UserAccount.AddAsync(account, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);

			// Load invitation roles
			var invitationRoles = await (
				from ip in this._DbContext.InvitationRole
				where ip.InvitationId == invitation.GetRequiredId()
				select ip
			).ToListAsync(cancellationToken);

			// Assign ALL roles from the invitation
			foreach (var invitationRole in invitationRoles) {
				await this._DbContext.UserAccountRole.AddAsync(
					new UserAccountRole {
						UserAccountId = account.GetRequiredId(),
						RoleId = invitationRole.RoleId
					},
					cancellationToken
				);
			}

			// Mark invitation as accepted
			invitation.Accept(DateTime.UtcNow);
			// Synchronous outbox cancellation retired (design §5.4): the email job's
			// send-time locked eligibility recheck is now the authoritative gate — an
			// accepted invitation resolves to CancelledIneligible at send, in email_log.
			await this._DbContext.SaveChangesAsync(cancellationToken);

			await tx.CommitAsync(cancellationToken);

			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation(
					"Staff invitation accepted: User {UserId} created with {RoleCount} roles from invitation {InvitationId}",
					user.GetRequiredId(),
					invitationRoles.Count,
					invitation.GetRequiredId()
				);
			}

			return user;
		} catch {
			await tx.RollbackAsync(cancellationToken);
			throw;
		}
	}

	public async Task<UserEntity> AcceptTenantInvitationAsync(
		AcceptTenantInvitationArgs args,
		CancellationToken cancellationToken = default
	) {
		var invitation = args.Invitation;
		var firstName = args.FirstName;
		var lastName = args.LastName;
		var passwordHash = args.PasswordHash;
		await using var tx = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);
		try {
			// Validate invitation has TenantId
			if (invitation.TenantId is null) {
				throw new InvalidOperationException(
					$"Tenant invitation {invitation.GetRequiredId()} has no TenantId"
				);
			}

			var tenantId = invitation.TenantId.Value;
			// The tenant row before the invitation, as in every path that takes both.
			await InvitationAcceptanceService._EnsureRoomForInviteeAsync(
				this._DbContext, tenantId, cancellationToken
			);

			await InvitationStatusTransitions.AcceptPendingOrThrowAsync(
				this._DbContext,
				invitation.GetRequiredId(),
				DateTime.UtcNow,
				cancellationToken
			);

			// Create user
			var user = new UserEntity {
				Email = invitation.Email,
				Password = passwordHash,
				FirstName = firstName,
				LastName = lastName,
				Status = UserStatus.Active,
				IsVerified = true
			};
			await this._DbContext.User.AddAsync(user, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);

			// Create tenant account
			var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
			await this._DbContext.UserAccount.AddAsync(account, cancellationToken);
			await this._DbContext.SaveChangesAsync(cancellationToken);

			// Load invitation roles
			var invitationRoles = await (
				from ip in this._DbContext.InvitationRole
				where ip.InvitationId == invitation.GetRequiredId()
				select ip
			).ToListAsync(cancellationToken);

			// Assign ALL roles from the invitation
			foreach (var invitationRole in invitationRoles) {
				await this._DbContext.UserAccountRole.AddAsync(
					new UserAccountRole {
						UserAccountId = account.GetRequiredId(),
						RoleId = invitationRole.RoleId
					},
					cancellationToken
				);
			}

			var tenant = await (
				from t in this._DbContext.Tenant
				where t.Id == tenantId && !t.IsDeleted
				select t
			).FirstOrDefaultAsync(cancellationToken);

			if (tenant is null) {
				throw new InvalidOperationException(
					$"Tenant {tenantId} not found for invitation {invitation.GetRequiredId()}"
				);
			}

			if (tenant.IsPending() && !tenant.IsSuspended()) {
				tenant.Status = TenantStatus.Active;
				tenant.UpdatedAt = DateTime.UtcNow;
			}

			// Mark invitation as accepted
			invitation.Accept(DateTime.UtcNow);
			// Synchronous outbox cancellation retired (design §5.4): the email job's
			// send-time locked eligibility recheck is now the authoritative gate — an
			// accepted invitation resolves to CancelledIneligible at send, in email_log.
			await this._DbContext.SaveChangesAsync(cancellationToken);

			await tx.CommitAsync(cancellationToken);

			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation(
					"Tenant invitation accepted: User {UserId} created in tenant {TenantId} with {RoleCount} roles from invitation {InvitationId}",
					user.GetRequiredId(),
					tenantId,
					invitationRoles.Count,
					invitation.GetRequiredId()
				);
			}

			return user;
		} catch {
			await tx.RollbackAsync(cancellationToken);
			throw;
		}
	}

	// The invitee's pending invitation already holds a place: refuse only when live members alone
	// leave none (limit lowered since). Takes the organisation row lock until the transaction ends.
	private static async Task _EnsureRoomForInviteeAsync(
		AppDbContext dbContext,
		Guid tenantId,
		CancellationToken cancellationToken
	) {
		var seats = await TenantSeats.LockAndCheckRoomForInviteeAsync(
			dbContext, tenantId, cancellationToken
		);
		if (!seats.HasRoom) {
			throw new TenantSeatLimitReachedException(seats.Limit);
		}
	}

	public async Task<UserEntity> AcceptTenantInvitationForExistingUserAsync(
		Invitation invitation,
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		await using var tx = await this._DbContext.Database
			.BeginTransactionAsync(cancellationToken);
		try {
			if (invitation.TenantId is null) {
				throw new InvalidOperationException(
					$"Tenant invitation {invitation.GetRequiredId()} has no TenantId"
				);
			}

			var tenantId = invitation.TenantId.Value;
			// Lock order: the identity (user) row before the tenant row.
			await TenantMembershipLockOrder.LockUserIdentityRowsAsync(
				this._DbContext, [userId], cancellationToken
			);
			await InvitationAcceptanceService._EnsureRoomForInviteeAsync(
				this._DbContext, tenantId, cancellationToken
			);

			await InvitationStatusTransitions.AcceptPendingOrThrowAsync(
				this._DbContext,
				invitation.GetRequiredId(),
				DateTime.UtcNow,
				cancellationToken
			);

			var user = await (
				from u in this._DbContext.User
				where u.Id == userId && !u.IsDeleted
				select u
			).FirstOrDefaultAsync(cancellationToken);

			if (user is null) {
				throw new InvalidOperationException(
					$"User {userId} not found for invitation acceptance"
				);
			}

			var hasStaffAccount = await (
				from ua in this._DbContext.UserAccount
				where ua.UserId == userId
					&& ua.Scope == AccountScope.Staff
					&& !ua.IsDeleted
				select ua
			).AnyAsync(cancellationToken);

			if (hasStaffAccount) {
				throw new InvalidOperationException(
					"Staff and tenant/project accounts are mutually exclusive"
				);
			}

			var existingTenantAccount = await (
				from ua in this._DbContext.UserAccount.Where(UserAccount.IsLiveTenantMembership)
				where ua.UserId == userId
					&& ua.TenantId == tenantId
				select ua
			).FirstOrDefaultAsync(cancellationToken);

			if (existingTenantAccount is not null) {
				throw new InvalidOperationException(
					"User is already member of tenant"
				);
			}

			var account = UserAccount.CreateTenantAccount(userId, tenantId);
			var addedAccount = await this._DbContext.UserAccount.AddAsync(account, cancellationToken);

			try {
				await this._DbContext.SaveChangesAsync(cancellationToken);
			} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolationOnTable(ex, "user_accounts")) {
				// Race condition: a concurrent request accepted the same tenant
				// invitation between our existence check and this insert. The
				// database-enforced membership invariant (ux_user_accounts_tenant_active)
				// rejected the duplicate row; treat this as the same
				// already-member outcome the synchronous check above returns.
				this._DbContext.Entry(addedAccount.Entity).State = EntityState.Detached;
				throw new InvalidOperationException("User is already member of tenant");
			}

			var invitationRoles = await (
				from ip in this._DbContext.InvitationRole
				where ip.InvitationId == invitation.GetRequiredId()
				select ip
			).ToListAsync(cancellationToken);

			foreach (var invitationRole in invitationRoles) {
				await this._DbContext.UserAccountRole.AddAsync(
					new UserAccountRole {
						UserAccountId = account.GetRequiredId(),
						RoleId = invitationRole.RoleId
					},
					cancellationToken
				);
			}

			var tenant = await (
				from t in this._DbContext.Tenant
				where t.Id == tenantId && !t.IsDeleted
				select t
			).FirstOrDefaultAsync(cancellationToken);

			if (tenant is null) {
				throw new InvalidOperationException(
					$"Tenant {tenantId} not found for invitation {invitation.GetRequiredId()}"
				);
			}

			if (tenant.IsPending() && !tenant.IsSuspended()) {
				tenant.Status = TenantStatus.Active;
				tenant.UpdatedAt = DateTime.UtcNow;
			}

			invitation.Accept(DateTime.UtcNow);
			// Synchronous outbox cancellation retired (design §5.4): the email job's
			// send-time locked eligibility recheck is now the authoritative gate — an
			// accepted invitation resolves to CancelledIneligible at send, in email_log.
			await this._DbContext.SaveChangesAsync(cancellationToken);

			await tx.CommitAsync(cancellationToken);

			if (this._Logger.IsEnabled(LogLevel.Information)) {
				this._Logger.LogInformation(
					"Tenant invitation accepted by existing user {UserId} in tenant {TenantId} with {RoleCount} roles from invitation {InvitationId}",
					userId,
					tenantId,
					invitationRoles.Count,
					invitation.GetRequiredId()
				);
			}

			return user;
		} catch {
			await tx.RollbackAsync(cancellationToken);
			throw;
		}
	}
}

/// <summary>Accepting would put the organisation over its places; nothing was written.</summary>
public sealed class TenantSeatLimitReachedException : Exception {
	public TenantSeatLimitReachedException(int limit)
		: base(TenantSeats.LimitReachedMessage(limit)) {
		this.Limit = limit;
	}

	public int Limit { get; }
}
