using System.Reflection;

using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Permissions.Entities;

namespace PublyApp.Api.Modules.Permissions;

/// <summary>
/// The single reflection walk over a permission catalog: public instance properties,
/// skipping each scope/slice <c>KeyPrefix</c>, yielding every <see cref="Permission"/>
/// with the slice that declares it. The seeder, the staff service and the snapshot
/// proof all read the catalog through this walk.
/// </summary>
public static class PermissionCatalogWalker {
	public static IEnumerable<(ISlicePermissions Slice, Permission Permission)> Enumerate(
		IScopePermissions scopePermissions
	) {
		foreach (var scopeProperty in scopePermissions.GetType()
			.GetProperties(BindingFlags.Public | BindingFlags.Instance)) {
			if (scopeProperty.Name == nameof(IScopePermissions.KeyPrefix)) {
				continue;
			}

			var sliceValue = scopeProperty.GetValue(scopePermissions);
			if (sliceValue is not ISlicePermissions slicePermissions) {
				continue;
			}

			foreach (var sliceProperty in slicePermissions.GetType()
				.GetProperties(BindingFlags.Public | BindingFlags.Instance)) {
				if (sliceProperty.Name == nameof(ISlicePermissions.KeyPrefix)) {
					continue;
				}

				if (sliceProperty.GetValue(slicePermissions) is Permission permission) {
					yield return (slicePermissions, permission);
				}
			}
		}
	}

	public static IEnumerable<(ISlicePermissions Slice, Permission Permission)> EnumerateAll() {
		foreach (var scopeProperty in typeof(AppPermissions)
			.GetProperties(BindingFlags.Public | BindingFlags.Static)) {
			if (scopeProperty.GetValue(null) is not IScopePermissions scopePermissions) {
				continue;
			}

			foreach (var entry in PermissionCatalogWalker.Enumerate(scopePermissions)) {
				yield return entry;
			}
		}
	}
}
