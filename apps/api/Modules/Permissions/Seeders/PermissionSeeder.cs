using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data;
using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Seeding;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Permissions.Seeders;

/// <summary>
/// Seeds Permission entities in the database.
/// </summary>
public class PermissionSeeder : IEntitySeeder {
	private readonly ILogger<PermissionSeeder> _Logger;

	public PermissionSeeder(ILogger<PermissionSeeder>? logger = null) {
		this._Logger = logger
			?? SeederLoggerUtils.CreateDefault<PermissionSeeder>();
	}

	public int Order {
		get {
			return 10;
		}
	}

	public async Task SeedAsync(AppDbContext dbContext, CancellationToken cancellationToken = default) {
		List<Permission> permissions = PermissionSeeder._GetPermissionsPool();

		var existingKeysQuery =
			from p in dbContext.Permission
			select p.Key;

		var existingKeys = await existingKeysQuery.ToListAsync(cancellationToken);
		var newPermissions = permissions
			.Where(p => !existingKeys.Contains(p.Key))
			.ToList();

		if (newPermissions.Count == 0) {
			this._Logger.LogInformation("Permission seeding skipped; all permissions already exist.");
			return;
		}

		await SeederInsertOrIgnore.RunAsync(
			dbContext,
			async () => {
				await dbContext.Permission.AddRangeAsync(newPermissions, cancellationToken);
				await dbContext.SaveChangesAsync(cancellationToken);
			},
			() => {
				if (this._Logger.IsEnabled(LogLevel.Information)) {
					this._Logger.LogInformation(
						"Seeded {Count} permissions.", newPermissions.Count
					);
				}
			},
			SeederInsertOrIgnore.LogAndIgnore(
				ex => this._Logger.LogWarning(
					ex, "Duplicate permissions detected during seeding; skipping insert."
				)
			),
			cancellationToken
		);
	}

	/// <summary>
	/// Extracts permission definitions from AppPermissions through the shared catalog walk.
	/// </summary>
	private static List<Permission> _GetPermissionsPool() {
		return PermissionCatalogWalker.EnumerateAll()
			.Select(entry => entry.Permission)
			.ToList();
	}
}

