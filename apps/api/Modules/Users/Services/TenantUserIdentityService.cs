using System.Data;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Uploads.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public class UpdateTenantUserIdentityDocument {
	public PatchField<string?> FirstName { get; set; } = PatchField<string?>.Absent();
	public PatchField<string?> LastName { get; set; } = PatchField<string?>.Absent();
	public PatchField<string?> AvatarUrl { get; set; } = PatchField<string?>.Absent();
}

public abstract record UpdateTenantUserIdentityResult {
	public sealed record Success(
		TenantUserDetailsData UserData
	) : UpdateTenantUserIdentityResult;
	public sealed record NotFound() : UpdateTenantUserIdentityResult;
}

public abstract record UpdateTenantUserEmailResult {
	public sealed record Success(
		TenantUserDetailsData UserData
	) : UpdateTenantUserEmailResult;
	public sealed record NotFound() : UpdateTenantUserEmailResult;
	public sealed record EmailAlreadyInUse() : UpdateTenantUserEmailResult;
}

public abstract record SuspendTenantUserIdentityResult {
	public sealed record Success(
		TenantUserDetailsData UserData
	) : SuspendTenantUserIdentityResult;
	public sealed record NotFound() : SuspendTenantUserIdentityResult;
	public sealed record AlreadySuspended() : SuspendTenantUserIdentityResult;
	public sealed record CannotSuspendLastAdmin() : SuspendTenantUserIdentityResult;
}

public abstract record ReactivateTenantUserIdentityResult {
	public sealed record Success(
		TenantUserDetailsData UserData
	) : ReactivateTenantUserIdentityResult;
	public sealed record NotFound() : ReactivateTenantUserIdentityResult;
	public sealed record NotSuspended() : ReactivateTenantUserIdentityResult;
}

public interface ITenantUserIdentityService {
	Task<UpdateTenantUserIdentityResult> UpdateTenantUserIdentityForStaffAsync(
		Guid userId,
		UpdateTenantUserIdentityDocument document,
		CancellationToken cancellationToken = default
	);
	Task<UpdateTenantUserEmailResult> UpdateTenantUserEmailForStaffAsync(
		Guid userId,
		string email,
		CancellationToken cancellationToken = default
	);
	Task<SuspendTenantUserIdentityResult> SuspendTenantUserIdentityForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	);
	Task<ReactivateTenantUserIdentityResult> ReactivateTenantUserIdentityForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class TenantUserIdentityService : ITenantUserIdentityService {
	private readonly AppDbContext _DbContext;
	private readonly IUploadAssetReferenceService _UploadReferences;

	public TenantUserIdentityService(
		AppDbContext dbContext,
		IUploadAssetReferenceService uploadReferences
	) {
		this._DbContext = dbContext;
		this._UploadReferences = uploadReferences;
	}

	public async Task<UpdateTenantUserIdentityResult> UpdateTenantUserIdentityForStaffAsync(
		Guid userId,
		UpdateTenantUserIdentityDocument document,
		CancellationToken cancellationToken = default
	) {
		var tenantUserQuery =
			from u in this._DbContext.User
			where u.Id == userId
				&& !u.IsDeleted
			where (
				from ua in this._DbContext.UserAccount
				where ua.UserId == userId
					&& ua.Scope == AccountScope.Tenant
				select ua
			).Any()
			select u;

		var user = await tenantUserQuery
			.FirstOrDefaultAsync(cancellationToken);

		if (user is null) {
			return new UpdateTenantUserIdentityResult.NotFound();
		}

		// Captured before mutation: the replaced avatar's reference is released in
		// the same unit of work as the entity write (#807 F5).
		var previousAvatarUrl = user.AvatarUrl;

		if (document.FirstName.IsPresent) {
			user.FirstName = document.FirstName.Value;
		}

		if (document.LastName.IsPresent) {
			user.LastName = document.LastName.Value;
		}

		if (document.AvatarUrl.IsPresent) {
			// Acquire the new blob's reference BEFORE the entity write so the URL
			// can never commit while its asset reads zero references (#807 F5).
			if (ServedUploadPath.ExtractOrNull(document.AvatarUrl.Value) is { } acquiredPath) {
				await this._UploadReferences.TryAddReferenceAsync(acquiredPath, cancellationToken);
			}
			user.AvatarUrl = document.AvatarUrl.Value;
		}

		user.UpdatedAt = DateTime.UtcNow;
		await this._DbContext.SaveChangesAsync(cancellationToken);

		if (document.AvatarUrl.IsPresent && previousAvatarUrl is not null
			&& ServedUploadPath.ExtractOrNull(previousAvatarUrl) is { } releasedPath
			&& previousAvatarUrl != user.AvatarUrl) {
			await this._UploadReferences.TryReleaseReferenceAsync(releasedPath, cancellationToken);
		}

		var userData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (userData is null) {
			throw new InvalidOperationException(
				"Tenant user not found after successful identity update. "
				+ "This indicates a data integrity issue."
			);
		}

		return new UpdateTenantUserIdentityResult.Success(userData);
	}

	public async Task<UpdateTenantUserEmailResult> UpdateTenantUserEmailForStaffAsync(
		Guid userId,
		string email,
		CancellationToken cancellationToken = default
	) {
		var normalizedEmail = email.Trim().ToLowerInvariant();

		var user = await this._BuildLiveTenantUserIdentityMutationQuery(userId)
			.FirstOrDefaultAsync(cancellationToken);

		if (user is null) {
			return new UpdateTenantUserEmailResult.NotFound();
		}

		if (!string.Equals(user.Email, normalizedEmail, StringComparison.Ordinal)) {
			var existing = await this._GetUserByEmailAsync(
				normalizedEmail,
				cancellationToken
			);
			if (existing is not null && existing.GetRequiredId() != userId) {
				return new UpdateTenantUserEmailResult.EmailAlreadyInUse();
			}

			user.Email = normalizedEmail;
			user.UpdatedAt = DateTime.UtcNow;
			await this._DbContext.SaveChangesAsync(cancellationToken);
		}

		var userData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (userData is null) {
			throw new InvalidOperationException(
				"Tenant user not found after successful email update. "
				+ "This indicates a data integrity issue."
			);
		}

		return new UpdateTenantUserEmailResult.Success(userData);
	}

	public async Task<SuspendTenantUserIdentityResult>
	SuspendTenantUserIdentityForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		var userData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (userData is null) {
			return new SuspendTenantUserIdentityResult.NotFound();
		}

		if (userData.User.IsSuspended()) {
			return new SuspendTenantUserIdentityResult.AlreadySuspended();
		}

		// READ COMMITTED, not SERIALIZABLE: this guard shares the last-admin invariant with the
		// tenant removal/demotion paths, which now protect it with the tenant row lock under
		// READ COMMITTED (see TenantMembershipLockOrder). SSI protected this only while every
		// participant was SERIALIZABLE.
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);

		try {
			// TenantMembershipLockOrder step 1: freeze this identity's membership set BEFORE
			// enumerating it. Without this the enumeration below is only a snapshot — a
			// concurrent create/restore could add an Admin membership in a tenant this
			// operation never locked, never guarded, and then stranded at zero active admins
			// when the status update lands. A set discovered before it is frozen is not a set.
			await TenantMembershipLockOrder.LockUserIdentityRowsAsync(
				this._DbContext,
				[userId],
				cancellationToken
			);

			// Step 2, across every tenant this user belongs to. The identity mutex above is
			// what makes this enumeration complete for the rest of the transaction: no new
			// membership can appear behind it. Locked in id order so it cannot deadlock
			// against a single-tenant path.
			var affectedTenantIds = (
				await (
					from ua in this._DbContext.UserAccount
					where ua.UserId == userId
						&& ua.Scope == AccountScope.Tenant
						&& ua.TenantId != null
						&& !ua.IsDeleted
					select ua.TenantId
				).Distinct().ToListAsync(cancellationToken)
			)
				// OfType drops the nullable wrapper without a null-forgiving operator; the
				// query already excludes null tenant ids.
				.OfType<Guid>()
				.ToList();

			await TenantMembershipLockOrder.LockTenantRowsAsync(
				this._DbContext,
				affectedTenantIds,
				cancellationToken
			);

			// Global suspension disables this user in every tenant. The last-admin
			// guard must therefore scan all active full-access role memberships atomically.
			var fullAccessAssignments = FullAccessRoleQueries.FullAccessAssignments(this._DbContext);
			var hasTenantWithoutAnotherActiveAdmin = await (
				from ua in this._DbContext.UserAccount
				join u in this._DbContext.User on ua.UserId equals u.Id
				join uap in fullAccessAssignments on ua.Id equals uap.UserAccountId
				where ua.UserId == userId
					&& ua.Scope == AccountScope.Tenant
					&& ua.TenantId != null
					&& ua.Status != AccountStatus.Suspended
					&& !ua.IsDeleted
					&& !u.IsDeleted
					&& u.Status != UserStatus.Suspended
				where !(
					from otherUa in this._DbContext.UserAccount
					join otherUser in this._DbContext.User on otherUa.UserId equals otherUser.Id
					join otherUap in fullAccessAssignments on otherUa.Id equals otherUap.UserAccountId
					where otherUa.TenantId == ua.TenantId
						&& otherUa.UserId != userId
						&& otherUa.Scope == AccountScope.Tenant
						&& otherUa.Status != AccountStatus.Suspended
						&& !otherUa.IsDeleted
						&& !otherUser.IsDeleted
						&& otherUser.Status != UserStatus.Suspended
					select otherUa
				).Any()
				select ua
			).AnyAsync(cancellationToken);

			if (hasTenantWithoutAnotherActiveAdmin) {
				await transaction.RollbackAsync(cancellationToken);
				return new SuspendTenantUserIdentityResult
					.CannotSuspendLastAdmin();
			}

			var now = DateTime.UtcNow;
			var updatedUserCount = await this._BuildLiveTenantUserIdentityMutationQuery(
				userId
			)
				.Where(x => x.Status != UserStatus.Suspended)
				.ExecuteUpdateAsync(
					setters => setters
						.SetProperty(x => x.Status, UserStatus.Suspended)
						.SetProperty(x => x.UpdatedAt, now),
					cancellationToken
				);

			if (updatedUserCount == 0) {
				await transaction.RollbackAsync(cancellationToken);
				return await this._ResolveSuspendTenantUserIdentityAfterNoRowsAsync(
					userId,
					cancellationToken
				);
			}

			await transaction.CommitAsync(cancellationToken);
		} catch {
			await transaction.RollbackAsync(cancellationToken);
			throw;
		}

		var updatedUserData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (updatedUserData is null) {
			throw new InvalidOperationException(
				"Tenant user not found after successful global suspend. "
				+ "This indicates a data integrity issue."
			);
		}

		return new SuspendTenantUserIdentityResult.Success(updatedUserData);
	}

	public async Task<ReactivateTenantUserIdentityResult>
	ReactivateTenantUserIdentityForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		var userData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (userData is null) {
			return new ReactivateTenantUserIdentityResult.NotFound();
		}

		if (!userData.User.IsSuspended()) {
			return new ReactivateTenantUserIdentityResult.NotSuspended();
		}

		var now = DateTime.UtcNow;
		var updatedUserCount = await this._BuildLiveTenantUserIdentityMutationQuery(userId)
			.Where(x => x.Status == UserStatus.Suspended)
			.ExecuteUpdateAsync(
				setters => setters
					.SetProperty(x => x.Status, UserStatus.Active)
					.SetProperty(x => x.UpdatedAt, now),
				cancellationToken
			);

		if (updatedUserCount == 0) {
			return await this._ResolveReactivateTenantUserIdentityAfterNoRowsAsync(
				userId,
				cancellationToken
			);
		}

		var updatedUserData = await this._GetTenantUserDetailsForStaffForMutationAsync(
			userId,
			cancellationToken
		);

		if (updatedUserData is null) {
			throw new InvalidOperationException(
				"Tenant user not found after successful global reactivation. "
				+ "This indicates a data integrity issue."
			);
		}

		return new ReactivateTenantUserIdentityResult.Success(updatedUserData);
	}

	private async Task<User?> _GetUserByEmailAsync(
		string email,
		CancellationToken cancellationToken = default
	) {
		var normalizedEmail = email.ToLowerInvariant();
		var query =
			from u in this._DbContext.User
			where u.Email == normalizedEmail
				&& !u.IsDeleted
			select u;

		return await query.FirstOrDefaultAsync(cancellationToken);
	}

	private async Task<TenantUserDetailsData?> _GetTenantUserDetailsForStaffForMutationAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		return await TenantUserDetailsQueries.GetForStaffAsync(
			this._DbContext,
			userId,
			cancellationToken
		);
	}

	private IQueryable<User> _BuildLiveTenantUserIdentityMutationQuery(Guid userId) {
		return this._DbContext.User.Where(u =>
			u.Id == userId
			&& !u.IsDeleted
			&& this._DbContext.UserAccount.Any(ua =>
				ua.UserId == u.Id
				&& ua.Scope == AccountScope.Tenant
			)
		);
	}

	private async Task<SuspendTenantUserIdentityResult>
	_ResolveSuspendTenantUserIdentityAfterNoRowsAsync(
		Guid userId,
		CancellationToken cancellationToken
	) {
		return await UserLifecycleStateResolver.ResolveAfterNoRowsAsync<SuspendTenantUserIdentityResult>(
			async token => (await this._GetTenantUserDetailsForStaffForMutationAsync(
				userId,
				token
			))?.User,
			expectsSuspended: true,
			notFound: () => new SuspendTenantUserIdentityResult.NotFound(),
			alreadyInTargetState: () => new SuspendTenantUserIdentityResult.AlreadySuspended(),
			unexpectedMessage:
				"Tenant user still matched global suspend preconditions after a 0-row update.",
			cancellationToken
		);
	}

	private async Task<ReactivateTenantUserIdentityResult>
	_ResolveReactivateTenantUserIdentityAfterNoRowsAsync(
		Guid userId,
		CancellationToken cancellationToken
	) {
		return await UserLifecycleStateResolver
			.ResolveAfterNoRowsAsync<ReactivateTenantUserIdentityResult>(
			async token => (await this._GetTenantUserDetailsForStaffForMutationAsync(
				userId,
				token
			))?.User,
			expectsSuspended: false,
			notFound: () => new ReactivateTenantUserIdentityResult.NotFound(),
			alreadyInTargetState: () => new ReactivateTenantUserIdentityResult.NotSuspended(),
			unexpectedMessage:
				"Tenant user still matched global reactivate preconditions after a 0-row update.",
			cancellationToken
		);
	}
}
