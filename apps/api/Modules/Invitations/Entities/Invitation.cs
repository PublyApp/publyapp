using System.Linq.Expressions;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.Utils;

using ProjectEntity = PublyApp.Api.Modules.Projects.Entities.Project;
using TenantEntity = PublyApp.Api.Modules.Tenants.Entities.Tenant;
using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.Invitations.Entities;

public class Invitation : BaseAttributes, IOptionalTenantEntity {
	private string _Email = string.Empty;

	/// <summary>Always the clean form, whatever the caller passes.</summary>
	public required string Email {
		get { return this._Email; }
		set { this._Email = value.ToCleanEmailAddress(); }
	}

	public InvitationScope Scope { get; set; } = InvitationScope.Tenant;

	public Guid? TenantId { get; set; }
	[JsonIgnore]
	public TenantEntity? Tenant { get; set; }

	public Guid? ProjectId { get; set; }
	[JsonIgnore]
	public ProjectEntity? Project { get; set; }

	public required string Token { get; set; }

	public required DateTime ExpiresAt { get; set; }

	// Persisted invitation lifecycle. Expiration is derived from Pending + ExpiresAt.
	public InvitationStatus Status { get; set; } = InvitationStatus.Pending;

	public DateTime? AcceptedAt { get; set; }

	public DateTime? RevokedAt { get; set; }

	public required Guid InvitedByUserId { get; set; }

	private UserEntity? _InvitedByUser;
	[JsonIgnore]
	public UserEntity InvitedByUser {
		get { return RequiredNavigation.Get(this._InvitedByUser, nameof(Invitation), nameof(this.InvitedByUser)); }
		set { this._InvitedByUser = value; }
	}

	// Multiple roles via junction table
	[JsonIgnore]
	public ICollection<InvitationRole> InvitationRoles { get; set; } = new List<InvitationRole>();

	// Helper property for easy access
	public List<Guid> RoleIds {
		get {
			return this.InvitationRoles.Select(ip => ip.RoleId).ToList();
		}
	}

	public bool IsStaffInvitation {
		get {
			return this.Scope == InvitationScope.Staff && this.TenantId is null && this.ProjectId is null;
		}
	}

	public bool IsTenantInvitation {
		get {
			return this.Scope == InvitationScope.Tenant && this.TenantId is not null && this.ProjectId is null;
		}
	}

	public bool IsProjectInvitation {
		get {
			return this.Scope == InvitationScope.Project && this.TenantId is not null && this.ProjectId is not null;
		}
	}

	/// <summary>How long an invitation stays acceptable after it is issued.</summary>
	public static readonly TimeSpan Lifetime = TimeSpan.FromDays(7);

	/// <summary>
	/// Issues a staff invitation in a valid initial state: random token, expiry
	/// <see cref="Lifetime"/> after <paramref name="utcNow"/>, lowercase e-mail.
	/// <paramref name="tokenLength"/> defaults to the application setting.
	/// </summary>
	public static Invitation IssueForStaff(
		string email,
		List<Guid> roleIds,
		Guid invitedByUserId,
		DateTime utcNow,
		int? tokenLength = null
	) {
		var invitation = Invitation.CreateStaffInvitationWithRoles(
			email,
			roleIds,
			invitedByUserId,
			utcNow + Invitation.Lifetime,
			Invitation._NewToken(tokenLength)
		);
		invitation.ValidateInvitationType();
		return invitation;
	}

	/// <summary>Tenant counterpart of <see cref="IssueForStaff"/>.</summary>
	public static Invitation IssueForTenant(
		string email,
		Guid tenantId,
		List<Guid> roleIds,
		Guid invitedByUserId,
		DateTime utcNow,
		int? tokenLength = null
	) {
		var invitation = Invitation.CreateTenantInvitationWithRoles(
			email,
			tenantId,
			roleIds,
			invitedByUserId,
			utcNow + Invitation.Lifetime,
			Invitation._NewToken(tokenLength)
		);
		invitation.ValidateInvitationType();
		return invitation;
	}

	/// <summary>
	/// The one limit on how many roles an invitation may give, staff or organisation: why it
	/// is refused, or null within the limit. <paramref name="maxRoles"/> defaults to the
	/// application setting.
	/// </summary>
	public static string? GetTooManyRolesReason(IReadOnlyCollection<Guid> roleIds, int? maxRoles = null) {
		var max = maxRoles ?? AppEnvironment.Instance.MAX_ROLES_PER_USER;
		return roleIds.Count > max ? $"Cannot assign more than {max} roles" : null;
	}

	private static string _NewToken(int? tokenLength) {
		return CryptoUtils.RandomString(tokenLength ?? AppEnvironment.Instance.INVITATION_TOKEN_LENGTH);
	}

	public static Invitation CreateStaffInvitationWithRoles(
		string email,
		List<Guid> roleIds,
		Guid invitedByUserId,
		DateTime expiresAt,
		string token
	) {
		var invitation = new Invitation {
			Email = email,
			Scope = InvitationScope.Staff,
			TenantId = null,
			ProjectId = null,
			InvitedByUserId = invitedByUserId,
			ExpiresAt = expiresAt,
			Token = token,
		};

		// Add roles via junction table
		// InvitationId will be set by EF Core when invitation is saved
		foreach (var roleId in roleIds) {
			invitation.InvitationRoles.Add(new InvitationRole {
				InvitationId = default, // Will be set by EF Core when invitation is saved
				RoleId = roleId
			});
		}

		return invitation;
	}

	public static Invitation CreateTenantInvitationWithRoles(
		string email,
		Guid tenantId,
		List<Guid> roleIds,
		Guid invitedByUserId,
		DateTime expiresAt,
		string token
	) {
		var invitation = new Invitation {
			Email = email,
			Scope = InvitationScope.Tenant,
			TenantId = tenantId,
			ProjectId = null,
			InvitedByUserId = invitedByUserId,
			ExpiresAt = expiresAt,
			Token = token,
		};

		// Add roles via junction table
		// InvitationId will be set by EF Core when invitation is saved
		foreach (var roleId in roleIds) {
			invitation.InvitationRoles.Add(new InvitationRole {
				InvitationId = default, // Will be set by EF Core when invitation is saved
				RoleId = roleId
			});
		}

		return invitation;
	}

	public static Invitation CreateProjectInvitationWithRoles(
		string email,
		Guid tenantId,
		Guid projectId,
		List<Guid> roleIds,
		Guid invitedByUserId,
		DateTime expiresAt,
		string token
	) {
		var invitation = new Invitation {
			Email = email,
			Scope = InvitationScope.Project,
			TenantId = tenantId,
			ProjectId = projectId,
			InvitedByUserId = invitedByUserId,
			ExpiresAt = expiresAt,
			Token = token,
		};

		// Add roles via junction table
		// InvitationId will be set by EF Core when invitation is saved
		foreach (var roleId in roleIds) {
			invitation.InvitationRoles.Add(new InvitationRole {
				InvitationId = default, // Will be set by EF Core when invitation is saved
				RoleId = roleId
			});
		}

		return invitation;
	}

	public void ValidateInvitationType() {
		switch (this.Scope) {
			case InvitationScope.Staff:
				if (this.TenantId is not null || this.ProjectId is not null) {
					throw new InvalidOperationException("Staff invitations cannot have TenantId or ProjectId");
				}
				break;
			case InvitationScope.Tenant:
				if (this.TenantId is null || this.ProjectId is not null) {
					throw new InvalidOperationException("Tenant invitations must have TenantId and no ProjectId");
				}
				break;
			case InvitationScope.Project:
				if (this.TenantId is null || this.ProjectId is null) {
					throw new InvalidOperationException("Project invitations must have TenantId and ProjectId");
				}
				break;
			default:
				throw new ArgumentOutOfRangeException(
					nameof(this.Scope),
					this.Scope,
					$"Unhandled InvitationScope: {this.Scope}"
				);
		}
	}

	/// <summary>
	/// True when <paramref name="email"/> is the address this invitation was sent to
	/// (case-insensitive).
	/// </summary>
	public bool IsAddressedTo(string email) {
		return string.Equals(this.Email, email, StringComparison.OrdinalIgnoreCase);
	}

	public bool CanBeAccepted(DateTime utcNow) {
		return this.IsPending()
			&& !this.IsDeleted
			&& this.ExpiresAt > utcNow;
	}

	/// <summary>
	/// Query form of "pending and not expired" (soft-deleted rows are filtered by the caller
	/// where it matters). The opposite of <see cref="IsExpired"/> among pending rows.
	/// </summary>
	public static Expression<Func<Invitation, bool>> IsOpen(DateTime utcNow) {
		return invitation => invitation.Status == InvitationStatus.Pending
			&& invitation.ExpiresAt > utcNow;
	}

	/// <summary>Why it can no longer be revoked or resent; null while pending and unexpired.</summary>
	public InvitationNotPendingReason? GetNotPendingReason(DateTime utcNow) {
		if (this.IsAccepted()) {
			return InvitationNotPendingReason.Accepted;
		}

		if (this.IsRevoked()) {
			return InvitationNotPendingReason.Revoked;
		}

		return this.IsExpired(utcNow) ? InvitationNotPendingReason.Expired : null;
	}

	/// <summary>Query form of "the tenant-scoped invitation <paramref name="invitationId"/> of this tenant".</summary>
	public static Expression<Func<Invitation, bool>> OfTenant(Guid tenantId, Guid invitationId) {
		return invitation => invitation.Id == invitationId
			&& invitation.Scope == InvitationScope.Tenant
			&& invitation.TenantId == tenantId;
	}

	public void Revoke(DateTime utcNow) {
		this.Status = InvitationStatus.Revoked;
		this.RevokedAt = utcNow;
	}

	public void Accept(DateTime utcNow) {
		this.Status = InvitationStatus.Accepted;
		this.AcceptedAt = utcNow;
	}

	public bool IsPending() {
		return Invitation.IsPending(this.Status);
	}

	public bool IsAccepted() {
		return Invitation.IsAccepted(this.Status);
	}

	public bool IsRevoked() {
		return Invitation.IsRevoked(this.Status);
	}

	public bool IsExpired(DateTime utcNow) {
		// Expiration is time-derived so rows do not need background writes when time passes.
		return this.IsPending()
			&& this.ExpiresAt <= utcNow;
	}

	public static bool IsPending(InvitationStatus status) {
		return status == InvitationStatus.Pending;
	}

	public static bool IsAccepted(InvitationStatus status) {
		return status == InvitationStatus.Accepted;
	}

	public static bool IsRevoked(InvitationStatus status) {
		return status == InvitationStatus.Revoked;
	}

	public static InvitationEffectiveStatus GetEffectiveStatus(
		InvitationStatus status,
		DateTime expiresAt,
		DateTime utcNow
	) {
		// Effective status is what list/filter APIs expose; it can include derived Expired.
		if (status == InvitationStatus.Pending && expiresAt <= utcNow) {
			return InvitationEffectiveStatus.Expired;
		}

		return status switch {
			InvitationStatus.Pending => InvitationEffectiveStatus.Pending,
			InvitationStatus.Accepted => InvitationEffectiveStatus.Accepted,
			InvitationStatus.Revoked => InvitationEffectiveStatus.Revoked,
			_ => InvitationEffectiveStatus.Pending,
		};
	}

	public static InvitationEffectiveStatus? ParseEffectiveStatus(string status) {
		if (string.Equals(status, nameof(InvitationEffectiveStatus.Pending), StringComparison.OrdinalIgnoreCase)) {
			return InvitationEffectiveStatus.Pending;
		}

		if (string.Equals(status, nameof(InvitationEffectiveStatus.Accepted), StringComparison.OrdinalIgnoreCase)) {
			return InvitationEffectiveStatus.Accepted;
		}

		if (string.Equals(status, nameof(InvitationEffectiveStatus.Expired), StringComparison.OrdinalIgnoreCase)) {
			return InvitationEffectiveStatus.Expired;
		}

		if (string.Equals(status, nameof(InvitationEffectiveStatus.Revoked), StringComparison.OrdinalIgnoreCase)) {
			return InvitationEffectiveStatus.Revoked;
		}

		return null;
	}

	public static string GetPersistedStatusDescription(InvitationStatus status) {
		return status switch {
			InvitationStatus.Pending => nameof(InvitationStatus.Pending),
			InvitationStatus.Accepted => nameof(InvitationStatus.Accepted),
			InvitationStatus.Revoked => nameof(InvitationStatus.Revoked),
			_ => "Unknown",
		};
	}

	public static string GetEffectiveStatusDescription(InvitationEffectiveStatus status) {
		return status switch {
			InvitationEffectiveStatus.Pending => nameof(InvitationEffectiveStatus.Pending),
			InvitationEffectiveStatus.Accepted => nameof(InvitationEffectiveStatus.Accepted),
			InvitationEffectiveStatus.Expired => nameof(InvitationEffectiveStatus.Expired),
			InvitationEffectiveStatus.Revoked => nameof(InvitationEffectiveStatus.Revoked),
			_ => "Unknown",
		};
	}
}

public enum InvitationScope {
	Staff = 0,
	Tenant = 1,
	Project = 2,
}

public enum InvitationNotPendingReason {
	Accepted,
	Revoked,
	Expired
}

public enum InvitationStatus {
	Pending,
	Accepted,
	Revoked
}

[JsonConverter(typeof(JsonStringEnumConverter<InvitationEffectiveStatus>))]
public enum InvitationEffectiveStatus {
	Pending,
	Accepted,
	Expired,
	Revoked
}
