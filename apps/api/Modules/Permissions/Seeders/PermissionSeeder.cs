using System.Reflection;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data;
using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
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
	/// Extracts permission definitions from AppPermissions by reflecting over its scope and slice permissions.
	/// </summary>
	private static List<Permission> _GetPermissionsPool() {
		var permissions = new List<Permission>();
		var appPermissionsType = typeof(AppPermissions);

		// Get all static properties of AppPermissions (Staff, Tenant, etc.)
		var scopeProperties = appPermissionsType.GetProperties(BindingFlags.Public | BindingFlags.Static);

		foreach (var scopeProperty in scopeProperties) {
			var scopeInstance = scopeProperty.GetValue(null);

			// Check if the instance implements IScopePermissions
			if (scopeInstance is not IScopePermissions) {
				continue;
			}

			var scopeType = scopeInstance.GetType();

			// Get all instance properties of the scope
			var sliceProperties = scopeType.GetProperties(BindingFlags.Public | BindingFlags.Instance);

			foreach (var sliceProperty in sliceProperties) {
				// Skip the KeyPrefix property
				if (sliceProperty.Name == nameof(IScopePermissions.KeyPrefix)) {
					continue;
				}

				var sliceInstance = sliceProperty.GetValue(scopeInstance);

				// Check if the instance implements ISlicePermissions
				if (sliceInstance is not ISlicePermissions) {
					continue;
				}

				var sliceType = sliceInstance.GetType();

				// Get all instance properties of the slice
				var permissionProperties = sliceType.GetProperties(BindingFlags.Public | BindingFlags.Instance);

				foreach (var permissionProperty in permissionProperties) {
					// Skip the KeyPrefix property
					if (permissionProperty.Name == nameof(ISlicePermissions.KeyPrefix)) {
						continue;
					}

					var permissionInstance = permissionProperty.GetValue(sliceInstance);

					// Check if the instance is a Permission
					if (permissionInstance is Permission permission) {
						permissions.Add(permission);
					}
				}
			}
		}

		return permissions;
	}
}

