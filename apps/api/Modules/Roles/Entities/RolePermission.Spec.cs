using FluentAssertions;

using PublyApp.Api.Modules.Permissions.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Entities;

public sealed class RolePermissionSpec {
	[Theory]
	[InlineData(PermissionScope.Tenant, false, PermissionScope.Tenant, true)]
	[InlineData(PermissionScope.Tenant, true, PermissionScope.Tenant, false)]
	[InlineData(PermissionScope.Staff, false, PermissionScope.Tenant, false)]
	[InlineData(PermissionScope.Staff, true, PermissionScope.Tenant, false)]
	public void ItShouldGrantOnlyALivePermissionOfTheRequestedScope(
		PermissionScope permissionScope,
		bool isDeleted,
		PermissionScope requested,
		bool expected
	) {
		var rolePermission = RolePermissionSpec._Held(permissionScope, isDeleted);

		RolePermission.GrantsIn(requested).Compile()(rolePermission).Should().Be(expected);
	}

	[Theory]
	[InlineData(PermissionScope.Staff, false, true)]
	[InlineData(PermissionScope.Tenant, false, true)]
	[InlineData(PermissionScope.Tenant, true, false)]
	public void ItShouldIgnoreTheScopeButNotTheDeletionWhenNoScopeIsGiven(
		PermissionScope permissionScope,
		bool isDeleted,
		bool expected
	) {
		var rolePermission = RolePermissionSpec._Held(permissionScope, isDeleted);

		RolePermission.GrantsIn(null).Compile()(rolePermission).Should().Be(expected);
	}

	private static RolePermission _Held(PermissionScope scope, bool isDeleted) {
		const string key = "spec";
		var permission = scope == PermissionScope.Staff
			? Permission.CreateStaffPermission(key)
			: Permission.CreateTenantPermission(key);
		permission.IsDeleted = isDeleted;
		return new RolePermission { PermissionKey = permission.Key, Permission = permission };
	}
}
