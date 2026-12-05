using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public sealed record StaffUserRoleSummary(
	Guid Id,
	string Name,
	string? Description
);

public sealed record StaffUserRolesSummary(
	List<StaffUserRoleSummary> AssignedRoles
);

public sealed record UpgradePasswordHashArgs(Guid UserId, string OldHash, string NewHash);

public abstract record UpdateStaffUserRolesServiceResult {
	public sealed record Success(
		List<StaffUserRoleSummary> AssignedRoles
	) : UpdateStaffUserRolesServiceResult;

	public sealed record UserNotFound() : UpdateStaffUserRolesServiceResult;

	public sealed record RolesNotFound(
		List<Guid> RoleIds
	) : UpdateStaffUserRolesServiceResult;

	public sealed record RolesNotStaffScope(
		List<Guid> RoleIds
	) : UpdateStaffUserRolesServiceResult;

	/// <summary>
	/// The update would strip the full-access system role from its last active holder.
	/// Same invariant as the tenant last-admin guard: losing it locks every staff member out.
	/// </summary>
	public sealed record LastFullAccessRoleRemoval() : UpdateStaffUserRolesServiceResult;
}

public abstract record SuspendStaffUserResult {
	public sealed record Success(StaffUserData UserData) : SuspendStaffUserResult;
	public sealed record NotFound() : SuspendStaffUserResult;
	public sealed record AlreadySuspended() : SuspendStaffUserResult;

	/// <summary>
	/// Suspending would leave zero active staff full-access holders. Same invariant as the
	/// tenant last-admin guard: losing it locks every staff member out.
	/// </summary>
	public sealed record CannotSuspendLastAdmin() : SuspendStaffUserResult;
}

public abstract record ReactivateStaffUserResult {
	public sealed record Success(StaffUserData UserData) : ReactivateStaffUserResult;
	public sealed record NotFound() : ReactivateStaffUserResult;
	public sealed record NotSuspended() : ReactivateStaffUserResult;
}

public abstract record DeleteStaffUserResult {
	public sealed record Success(
		StaffUserData UserData,
		Guid UserAccountId
	) : DeleteStaffUserResult;
	public sealed record NotFound() : DeleteStaffUserResult;
	public sealed record NotSuspended() : DeleteStaffUserResult;

	/// <summary>
	/// Deleting would remove the last staff full-access holder, leaving nobody able to grant
	/// the role again. Mirrors <see cref="SuspendStaffUserResult.CannotSuspendLastAdmin"/>.
	/// </summary>
	public sealed record CannotRemoveLastAdmin() : DeleteStaffUserResult;
}

public sealed record BulkStaffUserFailedItem(
	Guid UserId,
	string Error
);

public sealed record BulkStaffUserActionResult(
	int SucceededCount,
	int FailedCount,
	List<BulkStaffUserFailedItem> FailedItems
) : IBulkActionResult;

public abstract record CreateUserResult {
	public sealed record Success(User User) : CreateUserResult;
	public sealed record UserAlreadyExists(User User) : CreateUserResult;
}

public interface IUserService {
	Task<CreateUserResult> CreateUserAsync(User user, CancellationToken cancellationToken = default);
	Task<User?> GetUserByEmailAsync(string email, CancellationToken cancellationToken = default);
	Task<User?> GetUserByEmailVerificationTokenAsync(string token, CancellationToken cancellationToken = default);
	Task<User?> GetUserByPasswordResetTokenAsync(string token, CancellationToken cancellationToken = default);
	Task<User?> UpdateUserAsync(User user, CancellationToken cancellationToken = default);

	/// <summary>
	/// Replaces the stored password hash only if it still equals
	/// <c>OldHash</c>, so a concurrent password reset is never
	/// overwritten. Returns whether a row was updated.
	/// </summary>
	Task<bool> UpgradePasswordHashAsync(UpgradePasswordHashArgs args, CancellationToken cancellationToken = default);
	Task<User?> GetUserByIdAsync(Guid? id, CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public class UserService : IUserService {
	private readonly AppDbContext _DbContext;

	public UserService(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<CreateUserResult> CreateUserAsync(User user, CancellationToken cancellationToken = default) {
		// check if user already exists
		var existingUser = await this._DbContext.User
			.FirstOrDefaultAsync(u => u.Email == user.Email, cancellationToken);

		if (existingUser is not null) {
			return new CreateUserResult.UserAlreadyExists(existingUser);
		}

		var result = await this._DbContext.User.AddAsync(user, cancellationToken);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new CreateUserResult.Success(result.Entity);
	}

	public async Task<User?> GetUserByEmailAsync(string email, CancellationToken cancellationToken = default) {
		var normalizedEmail = email.ToLowerInvariant();
		var query =
			from u in this._DbContext.User
			where u.Email == normalizedEmail
			&& !u.IsDeleted
			// Check status and verification in the login handler so it can return tailored errors.
			select u;

		return await query.FirstOrDefaultAsync(cancellationToken);
	}

	public async Task<User?> UpdateUserAsync(User user, CancellationToken cancellationToken = default) {
		this._DbContext.User.Update(user);
		await this._DbContext.SaveChangesAsync(cancellationToken);
		return user;
	}

	public async Task<bool> UpgradePasswordHashAsync(UpgradePasswordHashArgs args, CancellationToken cancellationToken = default) {
		var updated = await this._DbContext.User
			.Where(u => u.Id == args.UserId && u.Password == args.OldHash)
			.ExecuteUpdateAsync(setters => setters.SetProperty(u => u.Password, args.NewHash), cancellationToken);
		return updated > 0;
	}

	public async Task<User?> GetUserByIdAsync(Guid? id, CancellationToken cancellationToken = default) {
		var query =
			from u in this._DbContext.User
			where u.Id == id
			select u;
		return await query.FirstOrDefaultAsync(cancellationToken);
	}

	public async Task<User?> GetUserByEmailVerificationTokenAsync(string token, CancellationToken cancellationToken = default) {
		var query =
			from u in this._DbContext.User
			where u.EmailVerifyToken == token
			select u;

		return await query.FirstOrDefaultAsync(cancellationToken);
	}

	public async Task<User?> GetUserByPasswordResetTokenAsync(string token, CancellationToken cancellationToken = default) {
		var query =
			from u in this._DbContext.User
			where u.PasswordResetToken == token
			select u;

		return await query.FirstOrDefaultAsync(cancellationToken);
	}
}
