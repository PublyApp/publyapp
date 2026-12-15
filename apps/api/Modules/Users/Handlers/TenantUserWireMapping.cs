using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers;

/// <summary>Wire results of the suspend and reactivate routes, shared by staff and tenant.</summary>
public static class TenantUserWireMapping {
	public static Staff.SuspendTenantUserResult ToSuspendedWire(this TenantUserData userData) {
		return new Staff.SuspendTenantUserResult {
			Id = userData.User.GetRequiredId(),
			Email = userData.User.Email,
			FirstName = userData.User.FirstName,
			LastName = userData.User.LastName,
			AvatarUrl = userData.User.AvatarUrl,
			IsFullAccess = userData.IsFullAccess,
			Roles = userData.Roles,
			Status = TenantUserWireMapping._Status(userData),
			TenantId = userData.Account.TenantId,
		};
	}

	public static Staff.ReactivateTenantUserResult ToReactivatedWire(this TenantUserData userData) {
		return new Staff.ReactivateTenantUserResult {
			Id = userData.User.GetRequiredId(),
			Email = userData.User.Email,
			FirstName = userData.User.FirstName,
			LastName = userData.User.LastName,
			AvatarUrl = userData.User.AvatarUrl,
			IsFullAccess = userData.IsFullAccess,
			Roles = userData.Roles,
			Status = TenantUserWireMapping._Status(userData),
			TenantId = userData.Account.TenantId,
		};
	}

	private static TenantUserStatus _Status(TenantUserData userData) {
		return UserAccount.GetTenantStatus(userData.User.Status, userData.Account.Status);
	}
}
