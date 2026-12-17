using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// Role and permission seeding/cleanup shared by specs that must build a role
/// outside the API. Each method was lifted byte-for-byte from its private copies.
/// </summary>
internal static class RoleTestHelper {
	/// <summary>Hard-deletes role links, permissions and roles for the given ids.</summary>
	public static async Task CleanupTenantRoleArtifactsAsync(
		ApiFixture fixture,
		IReadOnlyCollection<Guid> roleIds
	) {
		if (roleIds.Count == 0) {
			return;
		}

		await using var db = fixture.OpenDb();

		var roleIdList = roleIds.ToList();

		var linksToRemove = await (
			from uap in db.Context.UserAccountRole
			where roleIdList.Contains(uap.RoleId)
			select uap
		).ToListAsync();

		if (linksToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(linksToRemove);
		}

		var permissionsToRemove = await (
			from pp in db.Context.RolePermission
			where roleIdList.Contains(pp.RoleId)
			select pp
		).ToListAsync();

		if (permissionsToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(permissionsToRemove);
		}

		var rolesToRemove = (await (
			from p in db.Context.Role
			select p
		).ToListAsync())
			.Where(role => roleIdList.Contains(role.GetRequiredId()))
			.ToList();

		if (rolesToRemove.Count > 0) {
			db.Context.ForceHardDeleteRange(rolesToRemove);
			await db.Context.SaveChangesAsync();
		}
	}

	/// <summary>
	/// Adds a throwaway catalogue permission with a unique key and, when asked, soft-deletes it
	/// the way production does (a delete becomes <c>IsDeleted</c>, its role_permissions rows stay).
	/// Never touches the seeded catalogue, so specs sharing the database cannot collide.
	/// </summary>
	public static async Task<string> CreateThrowawayPermissionAsync(
		ApiFixture fixture,
		PermissionScope scope,
		bool softDeleted
	) {
		await using var db = fixture.OpenDb();

		var key = $"permdel-{Guid.NewGuid():N}";
		var permission = scope switch {
			PermissionScope.Staff => Permission.CreateStaffPermission(key),
			PermissionScope.Project => Permission.CreateProjectPermission(key),
			PermissionScope.Tenant => Permission.CreateTenantPermission(key),
			_ => throw new ArgumentOutOfRangeException(nameof(scope)),
		};
		_ = await db.Context.Permission.AddAsync(permission);
		await db.Context.SaveChangesAsync();

		if (softDeleted) {
			db.Context.Permission.Remove(permission);
			await db.Context.SaveChangesAsync();
		}

		return permission.Key;
	}

	/// <summary>Creates a tenant role and its permission rows.</summary>
	public static async Task<Guid> CreateTenantRoleWithPermissionsAsync(
		ApiFixture fixture,
		Guid tenantId,
		IEnumerable<string> permissionKeys,
		string namePrefix = "Tenant Settings General Spec",
		string description = "Created for tenant settings general permission assertions"
	) {
		await using var db = fixture.OpenDb();

		var role = Role.CreateTenantRole(
			tenantId,
			$"{namePrefix} {Guid.NewGuid().ToString("N")[..8]}",
			description
		);
		role.ValidateRoleType();

		_ = await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		var roleId = role.GetRequiredId();

		foreach (var permissionKey in permissionKeys) {
			_ = await db.Context.RolePermission.AddAsync(
				new RolePermission {
					RoleId = roleId,
					PermissionKey = permissionKey
				}
			);
		}

		await db.Context.SaveChangesAsync();

		return roleId;
	}

	/// <summary>
	/// Gives the seeded Acme member a throwaway role holding only
	/// <paramref name="permissionKey"/>, logs it in, runs <paramref name="act"/>
	/// with its session token, then removes the role.
	/// </summary>
	public static async Task WithAcmeMemberHoldingOnlyAsync(
		ApiFixture fixture,
		TestAuthClient authClient,
		Guid tenantId,
		string permissionKey,
		Func<string, Task> act
	) {
		var roleId = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			fixture,
			tenantId,
			[permissionKey]
		);
		try {
			await RoleTestHelper.AssignRoleToTenantUserAsync(
				fixture,
				TestConstants.AcmeUserEmail,
				tenantId,
				[roleId],
				"Expected the Acme member account to exist for the permission spec"
			);
			var token = await authClient.LoginAsync(
				TestConstants.AcmeUserEmail,
				TestConstants.SeedPassword
			);
			await act(token);
		} finally {
			await RoleTestHelper.CleanupTenantRoleArtifactsAsync(fixture, [roleId]);
		}
	}

	/// <summary>
	/// Assigns tenant role ids to the tenant account matching <paramref name="email"/>
	/// (case-insensitive, trimmed), bypassing the API.
	/// </summary>
	public static async Task AssignRoleToTenantUserAsync(
		ApiFixture fixture,
		string email,
		Guid tenantId,
		IReadOnlyCollection<Guid> roleIds,
		string notFoundMessage,
		string? missingIdMessage = null
	) {
		await using var db = fixture.OpenDb();

		var accountId = await RoleTestHelper._FindTenantUserAccountIdAsync(
			db.Context,
			tenantId,
			email,
			notFoundMessage,
			missingIdMessage
		);

		foreach (var roleId in roleIds) {
			_ = await db.Context.UserAccountRole.AddAsync(
				new UserAccountRole {
					UserAccountId = accountId,
					RoleId = roleId
				}
			);
		}

		await db.Context.SaveChangesAsync();
	}

	/// <summary>
	/// Resolves the tenant account id matching <paramref name="email"/>
	/// (case-insensitive, trimmed), bypassing the API.
	/// </summary>
	public static async Task<Guid> GetTenantUserAccountIdByEmailAsync(
		ApiFixture fixture,
		Guid tenantId,
		string email,
		string notFoundMessage,
		string? missingIdMessage = null
	) {
		await using var db = fixture.OpenDb();

		return await RoleTestHelper._FindTenantUserAccountIdAsync(
			db.Context,
			tenantId,
			email,
			notFoundMessage,
			missingIdMessage
		);
	}

	private static async Task<Guid> _FindTenantUserAccountIdAsync(
		AppDbContext context,
		Guid tenantId,
		string email,
		string notFoundMessage,
		string? missingIdMessage
	) {
		var trimmedEmail = email.Trim();

		var tenantUserAccounts = await (
			from account in context.UserAccount
			where account.Scope == AccountScope.Tenant
				&& account.TenantId == tenantId
				&& !account.IsDeleted
				&& !account.User.IsDeleted
			select new TenantUserAccountLookup(
				account.Id,
				account.User.Email
			)
		).ToListAsync();

		var tenantUserAccount = tenantUserAccounts.FirstOrDefault(account =>
			string.Equals(
				account.Email,
				trimmedEmail,
				StringComparison.OrdinalIgnoreCase
			)
		);

		if (tenantUserAccount is null) {
			throw new InvalidOperationException(notFoundMessage);
		}

		if (tenantUserAccount.Id is null) {
			throw new InvalidOperationException(missingIdMessage ?? notFoundMessage);
		}

		return tenantUserAccount.Id.Value;
	}

	private sealed record TenantUserAccountLookup(
		Guid? Id,
		string Email
	);

	/// <summary>Inserts a user-account/role junction row, including cross-tenant ones.</summary>
	public static async Task CreateCorruptCrossTenantJunctionRowAsync(
		ApiFixture fixture,
		Guid userAccountId,
		Guid roleId
	) {
		await using var db = fixture.OpenDb();

		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = userAccountId,
			RoleId = roleId,
		});
		_ = await db.Context.SaveChangesAsync();
	}

	/// <summary>Creates a tenant role with the given name.</summary>
	public static async Task<Guid> SeedTenantRoleWithNameAsync(
		ApiFixture fixture,
		Guid tenantId,
		string name
	) {
		await using var db = fixture.OpenDb();

		var role = Role.CreateTenantRole(tenantId, name, isDefault: false);
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		return role.GetRequiredId();
	}

	/// <summary>Creates a staff role with the given name.</summary>
	public static async Task<Guid> CreateStaffRoleAsync(
		ApiFixture fixture,
		string name
	) {
		await using var db = fixture.OpenDb();

		var role = Role.CreateStaffRole(name);
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		return role.GetRequiredId();
	}

	/// <summary>Assigns a role to a staff user's staff account.</summary>
	public static async Task AssignStaffRoleAsync(
		ApiFixture fixture,
		Guid userId,
		Guid roleId
	) {
		await using var db = fixture.OpenDb();

		var account = await db.Context.UserAccount.FirstAsync(candidate =>
			candidate.UserId == userId && candidate.Scope == AccountScope.Staff
		);
		await db.Context.UserAccountRole.AddAsync(new UserAccountRole {
			UserAccountId = account.GetRequiredId(),
			RoleId = roleId,
		});
		await db.Context.SaveChangesAsync();
	}

	/// <summary>Creates a staff role and assigns it in one call.</summary>
	public static async Task AttachStaffRoleAsync(
		ApiFixture fixture,
		Guid userId,
		string roleName
	) {
		var roleId = await RoleTestHelper.CreateStaffRoleAsync(fixture, roleName);
		await RoleTestHelper.AssignStaffRoleAsync(fixture, userId, roleId);
	}

	/// <summary>
	/// The tenant's default role, created on first use. The invitation list specs
	/// need a role row that already exists in the seeded tenant.
	/// </summary>
	public static async Task<Role> GetOrCreateDefaultTenantRoleAsync(
		ApiFixture fixture,
		Guid tenantId
	) {
		await using var db = fixture.OpenDb();

		var defaultRole = await db.Context.Role
			.Where(candidate =>
				candidate.TenantId == tenantId
				&& candidate.Scope == RoleScope.Tenant
				&& candidate.IsDefault
			)
			.FirstOrDefaultAsync();
		if (defaultRole is not null) {
			return defaultRole;
		}

		defaultRole = Role.CreateTenantRole(
			tenantId,
			name: SystemRoleNames.TenantDefault,
			description: "Default role with no permissions",
			isDefault: true
		);
		await db.Context.Role.AddAsync(defaultRole);
		await db.Context.SaveChangesAsync();

		return defaultRole;
	}
}
