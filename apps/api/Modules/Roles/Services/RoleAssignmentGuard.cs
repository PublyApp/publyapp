using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>
/// The only place that answers "may this actor hand out the full-access role?".
/// The role is a normal <see cref="Entities.Role"/> row with
/// <see cref="Entities.Role.IsFullAccess"/> set, so an assignment endpoint that only
/// checked its route permission could otherwise let a non-full-access staff member grant
/// themselves (or anybody else) every right. Every assignment surface MUST call this.
/// </summary>
public interface IRoleAssignmentGuard {
	/// <summary>Is the actor full access in the scope it acts in (staff, or one tenant)?</summary>
	Task<bool> ActorHasFullAccessAsync(
		RoleAssignmentActor actor,
		CancellationToken cancellationToken = default
	);

	/// <summary>May the actor hand out these roles from the scope it acts in?</summary>
	Task<bool> CanAssignRolesAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	);

	/// <summary>Does the staff actor hold every permission of these staff roles (so it may give them)?</summary>
	Task<bool> HoldsRolePermissionsAsync(
		StaffRoleGrantArgs args,
		CancellationToken cancellationToken = default
	);

	/// <summary>Of these roles of the tenant actor, which may it give (held permissions)?</summary>
	Task<HashSet<Guid>> FindGivableRoleIdsAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	);

	/// <summary>Of these staff roles, which may the staff actor give (full access, held permissions)?</summary>
	Task<HashSet<Guid>> FindGivableStaffRoleIdsAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	);
}

/// <summary>
/// Staff roles a staff user is about to give; <see cref="ReceiverUserIds"/> are the users who get
/// them (a role every one of them already holds is not given again).
/// </summary>
public sealed record StaffRoleGrantArgs(
	Guid StaffUserId,
	IReadOnlyCollection<Guid> RoleIds,
	IReadOnlyCollection<Guid>? ReceiverUserIds = null
);

/// <summary>
/// Who hands out roles, and from which scope. Build it only with <see cref="Staff"/> or
/// <see cref="InTenant"/>: the constructor is private, both factories refuse an empty Guid,
/// and the properties have no setter (so <c>with</c> cannot change them). A staff actor has
/// a null <see cref="TenantId"/>; a tenant actor only counts for full access held IN that
/// tenant (full access in another tenant, or as staff, does not).
/// </summary>
public sealed record RoleAssignmentActor {
	public Guid UserId { get; }

	public Guid? TenantId { get; }

	private RoleAssignmentActor(Guid userId, Guid? tenantId) {
		this.UserId = userId;
		this.TenantId = tenantId;
	}

	public static RoleAssignmentActor Staff(Guid userId) {
		return new RoleAssignmentActor(RoleAssignmentActor._Required(userId, nameof(userId)), null);
	}

	public static RoleAssignmentActor InTenant(Guid userId, Guid tenantId) {
		return new RoleAssignmentActor(
			RoleAssignmentActor._Required(userId, nameof(userId)),
			RoleAssignmentActor._Required(tenantId, nameof(tenantId))
		);
	}

	private static Guid _Required(Guid value, string name) {
		return value == Guid.Empty
			? throw new ArgumentException("An empty Guid is not a valid id", name)
			: value;
	}
}

[Service(ServiceLifetime.Scoped)]
public sealed class RoleAssignmentGuard : IRoleAssignmentGuard {
	private readonly AppDbContext _DbContext;

	public RoleAssignmentGuard(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}

	public async Task<bool> ActorHasFullAccessAsync(
		RoleAssignmentActor actor,
		CancellationToken cancellationToken = default
	) {
		return await RoleAssignmentQueries.ActorHasFullAccessAsync(
			this._DbContext,
			actor,
			cancellationToken
		);
	}

	public async Task<bool> CanAssignRolesAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		return await RoleAssignmentQueries.CanAssignRolesAsync(
			this._DbContext,
			actor,
			roleIds,
			cancellationToken
		);
	}

	public async Task<HashSet<Guid>> FindGivableRoleIdsAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		return await RoleAssignmentQueries.FindGivableRoleIdsAsync(
			this._DbContext,
			actor,
			roleIds,
			cancellationToken
		);
	}

	public async Task<HashSet<Guid>> FindGivableStaffRoleIdsAsync(
		Guid actorUserId,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		return await RoleAssignmentQueries.FindGivableStaffRoleIdsAsync(
			this._DbContext, actorUserId, roleIds, cancellationToken
		);
	}

	public async Task<bool> HoldsRolePermissionsAsync(
		StaffRoleGrantArgs args,
		CancellationToken cancellationToken = default
	) {
		return await RoleAssignmentQueries.StaffHoldsRolePermissionsAsync(this._DbContext, args, cancellationToken);
	}
}
