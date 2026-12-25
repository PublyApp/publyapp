using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using RouteTable = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Testing.Helpers;

internal static class StaffUserTestHelper {
	/// <param name="fullAccess">
	/// When true the account is granted the staff full-access system role — the
	/// replacement for the removed per-account admin level.
	/// </param>
	public static async Task<Guid> SeedStaffUserAsync(
		ApiFixture fixture,
		string email,
		string firstName = "Staff",
		string lastName = "User",
		bool fullAccess = false,
		UserStatus status = UserStatus.Active
	) {
		using var scope = fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = firstName,
			LastName = lastName,
			Status = status,
			IsVerified = true,
		};

		_ = await dbContext.User.AddAsync(user);
		await dbContext.SaveChangesAsync();

		// Direct seeding replaces the now-unmapped create endpoint in integration tests.
		var staffAccount = UserAccount.CreateStaffAccount(user.GetRequiredId());
		_ = await dbContext.UserAccount.AddAsync(staffAccount);
		await dbContext.SaveChangesAsync();

		if (fullAccess) {
			var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(dbContext);
			await FullAccessRoleTestHelper.AssignAsync(
				dbContext,
				staffAccount.GetRequiredId(),
				roleId
			);
		}

		return user.GetRequiredId();
	}

	/// <summary>
	/// Returns the id of the first staff-scoped role, ordered by name.
	/// </summary>
	public static async Task<Guid> GetAnyStaffRoleIdAsync(ApiFixture fixture) {
		using IServiceScope scope = fixture.Factory.Services.CreateScope();
		AppDbContext dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();

		Role role = await dbContext.Role
			.Where(role =>
				role.Scope == RoleScope.Staff
				&& !role.IsDeleted
			)
			.OrderBy(role => role.Name)
			.FirstAsync();

		return role.GetRequiredId();
	}

	/// <summary>
	/// Resolves a non-deleted user id by email from the given context.
	/// </summary>
	public static async Task<Guid> GetUserIdByEmailAsync(
		AppDbContext dbContext,
		string email
	) {
		var userId = await (
			from user in dbContext.User
			where user.Email == email
				&& !user.IsDeleted
			select user.Id
		).FirstOrDefaultAsync();

		if (userId is null) {
			throw new InvalidOperationException("Seeded user was not found.");
		}

		return userId.Value;
	}

	/// <summary>
	/// Seeds a staff user with no roles and returns its session token and id.
	/// </summary>
	public static async Task<(string Token, Guid UserId)> CreateUnprivilegedStaffUserAsync(
		ApiFixture fixture,
		TestAuthClient authClient,
		string emailPrefix = "no-perms",
		string firstName = "NoPerm",
		string lastName = "User"
	) {
		var email = $"{emailPrefix}-{Guid.NewGuid():N}@example.com";

		await using var db = fixture.OpenDb();

		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = firstName,
			LastName = lastName,
			IsVerified = true,
			Status = UserStatus.Active,
		};

		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();

		var userId = user.GetRequiredId();
		var staffAccount = UserAccount.CreateStaffAccount(userId);
		staffAccount.ValidateAccountType();
		_ = db.Context.UserAccount.Add(staffAccount);
		_ = await db.Context.SaveChangesAsync();

		var token = await authClient.LoginAsync(email, TestConstants.SeedPassword);
		return (token, userId);
	}

	/// <summary>
	/// Seeds a staff user that holds ONLY <paramref name="permissions"/> (no full access), so a
	/// route permission filter passes and any later 403 comes from a deeper check.
	/// </summary>
	public static async Task<(string Token, Guid UserId)> SeedStaffActorWithAsync(
		ApiFixture fixture,
		TestAuthClient authClient,
		params Permission[] permissions
	) {
		var email = $"limited-actor-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(fixture, email);
		await using var db = fixture.OpenDb();
		var role = Role.CreateStaffRole($"limited-{Guid.NewGuid():N}", "Test-only role");
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		foreach (var permission in permissions) {
			_ = db.Context.RolePermission.Add(new RolePermission {
				RoleId = role.GetRequiredId(),
				PermissionKey = permission.Key,
			});
		}

		var accountId = await db.Context.UserAccount
			.Where(ua => ua.UserId == userId && ua.Scope == AccountScope.Staff)
			.Select(ua => ua.GetRequiredId())
			.FirstAsync();
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = accountId,
			RoleId = role.GetRequiredId(),
		});
		_ = await db.Context.SaveChangesAsync();
		return (await authClient.LoginAsync(email, TestConstants.SeedPassword), userId);
	}

	/// <summary>
	/// Seeds a staff user with no roles and returns its session token.
	/// </summary>
	public static async Task<string> CreateUnprivilegedStaffUserTokenAsync(
		ApiFixture fixture,
		TestAuthClient authClient,
		string emailPrefix = "no-perms",
		string firstName = "NoPerm",
		string lastName = "User"
	) {
		var (token, _) = await StaffUserTestHelper.CreateUnprivilegedStaffUserAsync(
			fixture,
			authClient,
			emailPrefix,
			firstName,
			lastName
		);
		return token;
	}

	/// <summary>
	/// Resolves a staff user id by email through the staff list endpoint. Pass
	/// <paramref name="search"/> to let the API narrow the list first.
	/// </summary>
	public static async Task<string> GetStaffUserIdByEmailAsync(
		HttpClient http,
		string staffToken,
		string email,
		string? search = null
	) {
		return await http.GetListedIdByEmailAsync<StaffUserListItem>(
			StaffUserTestHelper.GetFindUrl(limit: 50, q: search),
			staffToken,
			email,
			$"Staff user with email '{email}' not found",
			candidate => candidate.Email,
			candidate => candidate.Id.ToString()
		);
	}

	private sealed record StaffUserListItem {
		public Guid Id { get; init; }
		public string Email { get; init; } = string.Empty;
	}

	/// <summary>Sets a staff user's status directly, bypassing the API.</summary>
	public static async Task SetStaffUserStatusAsync(
		AppDbContext dbContext,
		Guid userId,
		UserStatus status,
		CancellationToken cancellationToken
	) {
		_ = await dbContext.User
			.Where(x => x.Id == userId && !x.IsDeleted)
			.ExecuteUpdateAsync(
				setters => setters
					.SetProperty(x => x.Status, status)
					.SetProperty(x => x.UpdatedAt, DateTime.UtcNow),
				cancellationToken
			);
	}

	/// <summary>Seeds a plain verified user and returns its id.</summary>
	public static async Task<Guid> SeedUserAsync(AppDbContext db) {
		var user = new User {
			Email = $"inviter-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			IsVerified = true
		};
		db.User.Add(user);
		await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	/// <summary>Builds the staff-users list URL for every filter the specs exercise.</summary>
	public static string GetFindUrl(
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? q = null,
		string? status = null,
		string? excludeRoleId = null,
		string? access = null,
		string? timeZone = null
	) {
		var basePath = PathUtils.Join(
			RouteTable.Staff.Root,
			RouteTable.Users.ForStaff.Root,
			RouteTable.Users.ForStaff.Find
		);

		var queryParams = new List<string>();

		if (limit is not null) {
			queryParams.Add($"limit={limit}");
		}
		if (sortId is not null) {
			queryParams.Add($"sort_id={Uri.EscapeDataString(sortId)}");
		}
		if (sortOrder is not null) {
			queryParams.Add($"sort_order={Uri.EscapeDataString(sortOrder)}");
		}
		if (q is not null) {
			queryParams.Add($"q={Uri.EscapeDataString(q)}");
		}
		if (status is not null) {
			queryParams.Add($"status={Uri.EscapeDataString(status)}");
		}
		if (excludeRoleId is not null) {
			queryParams.Add($"exclude_role_id={Uri.EscapeDataString(excludeRoleId)}");
		}
		if (access is not null) {
			queryParams.Add($"access={Uri.EscapeDataString(access)}");
		}
		if (timeZone is not null) {
			queryParams.Add($"time_zone={Uri.EscapeDataString(timeZone)}");
		}

		var url = queryParams.Count > 0
			? $"{basePath}?{string.Join("&", queryParams)}"
			: basePath;
		return CursorWalkAssertions.AppendCursor(url, cursor);
	}

	/// <summary>Sets a staff user's global status directly.</summary>
	public static async Task SetStatusAsync(
		ApiFixture fixture,
		Guid userId,
		UserStatus status
	) {
		await using var db = fixture.OpenDb();
		await StaffUserTestHelper.SetStaffUserStatusAsync(
			db.Context,
			userId,
			status,
			CancellationToken.None
		);
	}

	/// <summary>Pins a staff user's CreatedAt through a Modified save.</summary>
	public static async Task SetCreatedAtAsync(
		ApiFixture fixture,
		Guid userId,
		DateTime createdAt
	) {
		await using var db = fixture.OpenDb();

		var user = await db.Context.User
			.FirstAsync(candidate => candidate.Id == userId);
		user.CreatedAt = createdAt;

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Pins a staff user's UpdatedAt, bypassing the audit interceptor.</summary>
	public static async Task SetUpdatedAtAsync(
		ApiFixture fixture,
		Guid userId,
		DateTime updatedAt
	) {
		await using var db = fixture.OpenDb();

		await db.Context.Database.ExecuteSqlRawAsync(
			"UPDATE users SET updated_at = {0} WHERE id = {1}",
			updatedAt,
			userId
		);
	}

	/// <summary>Sets a staff user's first name directly.</summary>
	public static async Task SetFirstNameAsync(
		ApiFixture fixture,
		Guid userId,
		string firstName
	) {
		await using var db = fixture.OpenDb();

		var user = await db.Context.User
			.FirstAsync(candidate => candidate.Id == userId);
		user.FirstName = firstName;

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Sets a staff user's last name directly.</summary>
	public static async Task SetLastNameAsync(
		ApiFixture fixture,
		Guid userId,
		string lastName
	) {
		await using var db = fixture.OpenDb();

		var user = await db.Context.User
			.FirstAsync(candidate => candidate.Id == userId);
		user.LastName = lastName;

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Grants or withholds the staff full-access role.</summary>
	public static async Task SetFullAccessAsync(
		ApiFixture fixture,
		Guid userId,
		bool fullAccess
	) {
		await using var db = fixture.OpenDb();

		var account = await db.Context.UserAccount
			.FirstAsync(candidate =>
				candidate.UserId == userId
				&& candidate.Scope == AccountScope.Staff
			);

		if (!fullAccess) {
			return;
		}

		var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context);
		await FullAccessRoleTestHelper.AssignAsync(
			db.Context,
			account.GetRequiredId(),
			roleId
		);
	}

	/// <summary>
	/// Swaps two staff user ids, redirecting their accounts, so the UUID v7
	/// tiebreaker is exercised rather than insertion order.
	/// </summary>
	public static async Task SwapIdsAsync(
		ApiFixture fixture,
		Guid idA,
		Guid idB
	) {
		await using var db = fixture.OpenDb();
		await using var transaction = await db.Context.Database.BeginTransactionAsync();

		// Disable FK enforcement triggers on both tables so the swap does not
		// violate non-deferrable constraints; the transaction re-enables them.
		await db.Context.Database.ExecuteSqlRawAsync(
			"ALTER TABLE users DISABLE TRIGGER ALL; ALTER TABLE user_accounts DISABLE TRIGGER ALL"
		);

		var temp = Guid.NewGuid();
		await StaffUserTestHelper._MoveUserIdAsync(db.Context, temp, idA);
		await StaffUserTestHelper._MoveUserIdAsync(db.Context, idA, idB);
		await StaffUserTestHelper._MoveUserIdAsync(db.Context, idB, temp);

		await transaction.CommitAsync();
	}

	private static async Task _MoveUserIdAsync(
		AppDbContext dbContext,
		Guid from,
		Guid to
	) {
		await dbContext.Database.ExecuteSqlRawAsync(
			"UPDATE users SET id = {0} WHERE id = {1}",
			from,
			to
		);
		await dbContext.Database.ExecuteSqlRawAsync(
			"UPDATE user_accounts SET user_id = {0} WHERE user_id = {1}",
			from,
			to
		);
	}
}
