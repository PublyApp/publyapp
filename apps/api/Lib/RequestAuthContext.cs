using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Lib;

public interface IRequestAuthContext {
	// Session/Identity
	string? SessionToken { get; set; }
	Guid? UserId { get; set; }
	bool IsAuthenticated { get; }

	/// <summary>
	/// The session behind the request, set by SessionAuthFilter. Handlers never read it: they ask
	/// <see cref="MayActOnTenant"/>, <see cref="MayActOnStaffSurface"/> and <see cref="RestrictedTenantId"/>.
	/// </summary>
	Session? Session { get; set; }

	/// <summary>Whether the session may act on this tenant (impersonation sessions: only their own).</summary>
	bool MayActOnTenant(Guid tenantId);

	/// <summary>Whether the session may use the staff surface (impersonation sessions may not).</summary>
	bool MayActOnStaffSurface();

	/// <summary>The only tenant the session may list or act on, null when it is not restricted.</summary>
	Guid? RestrictedTenantId();

	// Staff scope
	UserAccount? AccountStaff { get; set; }

	// Tenant scope
	string? TenantId { get; set; }
	UserAccount? AccountTenant { get; set; }
	bool IsTenantAuthorized { get; }

	/// <summary>
	/// Gets the staff account with a null check. Throws InvalidOperationException if no
	/// staff principal is in the context, which means the endpoint is missing
	/// .WithPermission() middleware. The same safe-accessor shape as GetRequiredId().
	/// </summary>
	UserAccount GetRequiredStaffAccount();

	/// <summary>
	/// Gets the tenant account with a null check. Throws InvalidOperationException if no
	/// tenant principal is in the context, which means the endpoint is missing
	/// .WithTenantPermission(...) middleware. The same safe-accessor shape as GetRequiredId().
	/// </summary>
	UserAccount GetRequiredTenantAccount();

	/// <summary>
	/// The tenant id of the request, as TenantAuthFilter checked it: the tenant of the account it
	/// stored after the membership check. Throws InvalidOperationException when that filter has not
	/// run, the same as <see cref="GetRequiredTenantAccount"/>. Handlers read the tenant id here only.
	/// </summary>
	Guid GetRequiredTenantId();
}

public class RequestAuthContext : IRequestAuthContext {
	// Session/Identity
	public string? SessionToken { get; set; }
	public Guid? UserId { get; set; }

	public Session? Session { get; set; }

	public bool MayActOnTenant(Guid tenantId) {
		return this.Session?.IsUsableForTenant(tenantId) ?? true;
	}

	public bool MayActOnStaffSurface() {
		return this.Session?.IsUsableOnStaffSurface() ?? true;
	}

	public Guid? RestrictedTenantId() {
		return this.Session?.RestrictedTenantId();
	}

	public bool IsAuthenticated {
		get {
			return !string.IsNullOrEmpty(this.SessionToken) && this.UserId.HasValue;
		}
	}

	// Staff scope
	public UserAccount? AccountStaff { get; set; }

	// Tenant scope
	public string? TenantId { get; set; }
	public UserAccount? AccountTenant { get; set; }

	public bool IsTenantAuthorized {
		get {
			return this.AccountTenant is not null &&
		!this.AccountTenant.IsSuspended() &&
		this.AccountTenant.Scope == AccountScope.Tenant;
		}
	}

	public UserAccount GetRequiredStaffAccount() {
		var account = this.AccountStaff;
		if (account is null) {
			throw new InvalidOperationException(
				"Staff account not found in auth context. "
				+ "Ensure the endpoint has .WithPermission() middleware."
			);
		}
		return account;
	}

	public UserAccount GetRequiredTenantAccount() {
		var account = this.AccountTenant;
		if (account is null) {
			throw new InvalidOperationException(
				"Tenant account not found in auth context. "
				+ "Ensure the endpoint has .WithTenantPermission(...) middleware."
			);
		}
		return account;
	}

	public Guid GetRequiredTenantId() {
		var tenantId = this.GetRequiredTenantAccount().TenantId;
		if (tenantId is null) {
			throw new InvalidOperationException("Tenant account has no tenant id.");
		}

		return tenantId.Value;
	}
}
