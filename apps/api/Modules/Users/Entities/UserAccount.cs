using System.Linq.Expressions;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;

namespace PublyApp.Api.Modules.Users.Entities;

/// <summary>
/// Unified account table for users across all scopes (Staff, Tenant, Project)
/// </summary>
public class UserAccount : BaseAttributes, IOptionalTenantEntity {
	public required Guid UserId { get; set; }

	private User? _User;
	[JsonIgnore]
	public User User {
		get { return RequiredNavigation.Get(this._User, nameof(UserAccount), nameof(this.User)); }
		set { this._User = value; }
	}

	public Guid? TenantId { get; set; }  // Nullable for staff accounts
	[JsonIgnore]
	public PublyApp.Api.Modules.Tenants.Entities.Tenant? Tenant { get; set; }

	public Guid? ProjectId { get; set; }  // Nullable for staff/tenant accounts
	[JsonIgnore]
	public PublyApp.Api.Modules.Projects.Entities.Project? Project { get; set; }

	public AccountScope Scope { get; set; } = AccountScope.Tenant;

	// Membership-local lifecycle only. Global user suspension is derived from User.Status.
	public AccountStatus Status { get; set; } = AccountStatus.Active;

	// Computed properties for easy identification
	public bool IsStaffAccount {
		get {
			return this.Scope == AccountScope.Staff && this.TenantId is null && this.ProjectId is null;
		}
	}

	/// <summary>
	/// Specification of a live tenant membership, translatable by EF: the
	/// query form of <see cref="IsTenantAccount"/> plus "not soft-deleted".
	/// Keep both in step; the CK_UserAccount_Tenant_Constraints check makes
	/// every Scope == Tenant row satisfy the tenant/project terms.
	/// </summary>
	public static Expression<Func<UserAccount, bool>> IsLiveTenantMembership { get; } =
		ua => ua.Scope == AccountScope.Tenant
			&& ua.TenantId != null
			&& ua.ProjectId == null
			&& !ua.IsDeleted;

	/// <summary>
	/// Specification of an account that may act today, whatever its scope:
	/// not soft-deleted, not suspended, user neither deleted nor suspended.
	/// Compose it with the scope filter at the call site
	/// (<see cref="IsLiveTenantMembership"/>, or see
	/// <see cref="UserAccountQueries.WhereUsableTenantMembership"/>).
	/// </summary>
	public static Expression<Func<UserAccount, bool>> IsUsable { get; } =
		ua => !ua.IsDeleted
			&& ua.Status != AccountStatus.Suspended
			&& !ua.User.IsDeleted
			&& ua.User.Status != UserStatus.Suspended;

	/// <summary>
	/// In-memory form of <see cref="IsUsable"/> for an account whose user is
	/// loaded apart from the navigation. Keep both in step (a spec pins them).
	/// </summary>
	public bool IsUsableFor(User user) {
		return !this.IsDeleted
			&& this.Status != AccountStatus.Suspended
			&& !user.IsDeleted
			&& user.Status != UserStatus.Suspended;
	}

	// Query form: UserAccount.IsLiveTenantMembership.
	public bool IsTenantAccount {
		get {
			return this.Scope == AccountScope.Tenant && this.TenantId is not null && this.ProjectId is null;
		}
	}

	public bool IsProjectAccount {
		get {
			return this.Scope == AccountScope.Project && this.TenantId is not null && this.ProjectId is not null;
		}
	}

	// Factory methods for type-safe creation
	public static UserAccount CreateStaffAccount(Guid userId) {
		return new UserAccount {
			UserId = userId,
			Scope = AccountScope.Staff,
			TenantId = null,
			ProjectId = null,
		};
	}

	public static UserAccount CreateTenantAccount(Guid userId, Guid tenantId) {
		return new UserAccount {
			UserId = userId,
			Scope = AccountScope.Tenant,
			TenantId = tenantId,
			ProjectId = null,
		};
	}

	public static UserAccount CreateProjectAccount(Guid userId, Guid tenantId, Guid projectId) {
		return new UserAccount {
			UserId = userId,
			Scope = AccountScope.Project,
			TenantId = tenantId,
			ProjectId = projectId
		};
	}

	// Validation
	public void ValidateAccountType() {
		switch (this.Scope) {
			case AccountScope.Staff:
				if (this.TenantId is not null || this.ProjectId is not null) {
					throw new InvalidOperationException("Staff accounts cannot have TenantId or ProjectId");
				}
				break;
			case AccountScope.Tenant:
				if (this.TenantId is null || this.ProjectId is not null) {
					throw new InvalidOperationException("Tenant accounts must have TenantId but not ProjectId");
				}
				break;
			case AccountScope.Project:
				if (this.TenantId is null || this.ProjectId is null) {
					throw new InvalidOperationException("Project accounts must have both TenantId and ProjectId");
				}
				break;
			default:
				throw new ArgumentOutOfRangeException(
					nameof(this.Scope),
					this.Scope,
					$"Unhandled AccountScope: {this.Scope}"
				);
		}
	}

	// navigation properties
	[JsonIgnore]
	public ICollection<UserAccountRole> UserAccountRoles { get; set; } = [];

	public static AccountStatus? ParseStatus(string statusString) {
		var isSuspended = string.Equals(
			statusString,
			nameof(AccountStatus.Suspended),
			StringComparison.OrdinalIgnoreCase
		);
		if (isSuspended) {
			return AccountStatus.Suspended;
		}

		var isActive = string.Equals(
			statusString,
			nameof(AccountStatus.Active),
			StringComparison.OrdinalIgnoreCase
		);
		if (isActive) {
			return AccountStatus.Active;
		}

		return null;
	}

	public static TenantUserStatus? ParseTenantStatus(string statusString) {
		// Tenant-user filtering accepts the derived read-model status, not just persisted account states.
		var isGloballySuspended = string.Equals(
			statusString,
			"globally_suspended",
			StringComparison.OrdinalIgnoreCase
		) || string.Equals(
			statusString,
			nameof(TenantUserStatus.GloballySuspended),
			StringComparison.OrdinalIgnoreCase
		);
		if (isGloballySuspended) {
			return TenantUserStatus.GloballySuspended;
		}

		var isSuspended = string.Equals(
			statusString,
			nameof(TenantUserStatus.Suspended),
			StringComparison.OrdinalIgnoreCase
		);
		if (isSuspended) {
			return TenantUserStatus.Suspended;
		}

		var isActive = string.Equals(
			statusString,
			nameof(TenantUserStatus.Active),
			StringComparison.OrdinalIgnoreCase
		);
		if (isActive) {
			return TenantUserStatus.Active;
		}

		return null;
	}

	public static TenantUserStatus GetTenantStatus(
		UserStatus userStatus,
		AccountStatus accountStatus
	) {
		// Global identity suspension has precedence over the membership-local status in tenant UIs.
		bool isUserGloballySuspended = User.IsSuspended(userStatus);
		bool isMembershipSuspended = UserAccount.IsSuspended(accountStatus);

		if (isUserGloballySuspended) {
			return TenantUserStatus.GloballySuspended;
		}

		if (isMembershipSuspended) {
			return TenantUserStatus.Suspended;
		}

		return TenantUserStatus.Active;
	}

	public bool IsActive() {
		return UserAccount.IsActive(this.Status);
	}

	public bool IsSuspended() {
		return UserAccount.IsSuspended(this.Status);
	}

	public static bool IsActive(AccountStatus status) {
		return status == AccountStatus.Active;
	}

	public static bool IsSuspended(AccountStatus status) {
		return status == AccountStatus.Suspended;
	}

	public static string GetStatusDescription(AccountStatus status) {
		return status switch {
			AccountStatus.Active => nameof(AccountStatus.Active),
			AccountStatus.Suspended => nameof(AccountStatus.Suspended),
			_ => "Unknown"
		};
	}

	public static string GetStatusDescription(TenantUserStatus status) {
		return status switch {
			TenantUserStatus.Active => nameof(TenantUserStatus.Active),
			TenantUserStatus.Suspended => nameof(TenantUserStatus.Suspended),
			TenantUserStatus.GloballySuspended => nameof(TenantUserStatus.GloballySuspended),
			_ => "Unknown"
		};
	}
}

public enum AccountScope {
	Staff = 0,
	Tenant = 1,
	Project = 2
}

public enum AccountStatus {
	Active = 0,
	Suspended = 1,
}

[JsonConverter(typeof(JsonStringEnumConverter<TenantUserStatus>))]
public enum TenantUserStatus {
	Active = 0,
	Suspended = 1,
	GloballySuspended = 2,
}

public static class UserAccountQueries {
	/// <summary>
	/// The single rule for "this user may act in a tenant": a live tenant
	/// membership whose account and user are both usable. Shared by the
	/// per-request tenant check and the impersonation target selection.
	/// </summary>
	public static IQueryable<UserAccount> WhereUsableTenantMembership(this IQueryable<UserAccount> source) {
		return source
			.Where(UserAccount.IsLiveTenantMembership)
			.Where(UserAccount.IsUsable);
	}
}
