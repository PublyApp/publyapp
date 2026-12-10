using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public static class UserAccountQueries {
	/// <summary>
	/// The single rule for "this user may act in a tenant": a live tenant
	/// membership whose account and user are both usable. Shared by the
	/// per-request tenant check and the impersonation target selection.
	/// </summary>
	public static IQueryable<UserAccount> WhereUsableTenantMembership(this IQueryable<UserAccount> source) {
		return source
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(UserAccount.IsUsableTenantMembershipRest);
	}
}
