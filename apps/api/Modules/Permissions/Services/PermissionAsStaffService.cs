using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Permissions.Services;

public class PermissionAsStaffItem {
	public string Key { get; set; } = string.Empty;
	public string Name { get; set; } = string.Empty;
	public string Description { get; set; } = string.Empty;
	// Staff catalog only (null elsewhere: no answer, nothing to lock): the viewer may give this
	// permission to a role (they hold it, or have full access). Comfort for the screen; the role
	// endpoints still judge.
	public bool? MayGive { get; set; }
}

public interface IPermissionAsStaffService {
	Task<Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>> FindStaffPermissionsAsync(
		string? language = null,
		CancellationToken? cancellationToken = default
	);

	Task<Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>> FindTenantPermissionsAsync(
		string? language = null,
		CancellationToken? cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public class PermissionAsStaffService : IPermissionAsStaffService {
	private readonly AppDbContext _DbContext;
	public PermissionAsStaffService(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public Task<Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>> FindStaffPermissionsAsync(
		string? language = null,
		CancellationToken? cancellationToken = default
	) {
		return this._FindPermissionsAsync(
			AppPermissions.Staff,
			language,
			cancellationToken
		);
	}

	public Task<Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>> FindTenantPermissionsAsync(
		string? language = null,
		CancellationToken? cancellationToken = default
	) {
		return this._FindPermissionsAsync(
			AppPermissions.Tenant,
			language,
			cancellationToken
		);
	}

	private async Task<Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>> _FindPermissionsAsync(
		IScopePermissions scopePermissions,
		string? language = null,
		CancellationToken? cancellationToken = default
	) {
		var effectiveLanguage = language ?? SupportedLanguage.English;

		var runtimePermissionsMappedBySlice = new Dictionary<
			string, // slice key prefix
			Dictionary<string, Permission> // permission key -> permission item
		>();

		var outputPermissionsMappedBySlice = new Dictionary<
			string, // slice key prefix
			Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
		>();

		var runtimePermissionsKeys = new HashSet<string>();

		// Walk the scope permissions through the shared catalog walk, grouping each
		// permission under the slice that declares it.
		var catalog = PermissionCatalogWalker.Enumerate(scopePermissions);
		foreach (var (slicePermissions, permission) in catalog) {
			// Ensure the dictionary entry exists for this slice key prefix
			if (!runtimePermissionsMappedBySlice.TryGetValue(
				slicePermissions.KeyPrefix,
				out var sliceDict
			)) {
				sliceDict = new Dictionary<string, Permission>();
				runtimePermissionsMappedBySlice[slicePermissions.KeyPrefix] = sliceDict;
			}

			sliceDict.Add(permission.Key, permission);
			runtimePermissionsKeys.Add(permission.Key);
		}

		// From the scope permissions, check which permissions are present in the database
		if (runtimePermissionsKeys.Count == 0) {
			return outputPermissionsMappedBySlice;
		}

		// Query database to find which permissions exist
		var query =
			from p in this._DbContext.Permission
			where runtimePermissionsKeys.Contains(p.Key) && !p.IsDeleted
			select p;

		var dbPermissions = await query.ToListAsync(cancellationToken ?? default);
		var dbPermissionsMappedByKey = dbPermissions.ToDictionary(p => p.Key, p => p);

		foreach (var (sliceKeyPrefix, runtimePermissions) in runtimePermissionsMappedBySlice) {
			// Ensure the dictionary entry exists for this slice key prefix
			if (!outputPermissionsMappedBySlice.TryGetValue(sliceKeyPrefix, out var outputSliceDict)) {
				outputSliceDict = new Dictionary<string, PermissionAsStaffItem>();
				outputPermissionsMappedBySlice[sliceKeyPrefix] = outputSliceDict;
			}

			foreach (var (runtimePermissionKey, runtimePermission) in runtimePermissions) {
				if (!dbPermissionsMappedByKey.ContainsKey(runtimePermissionKey)) {
					continue;
				}

				var translation = runtimePermission.GetTranslation(effectiveLanguage);
				outputSliceDict[runtimePermissionKey] = new PermissionAsStaffItem {
					Key = runtimePermissionKey,
					Name = translation?.Name ?? string.Empty,
					Description = translation?.Description ?? string.Empty
				};
			}
		}

		return outputPermissionsMappedBySlice;
	}
}
