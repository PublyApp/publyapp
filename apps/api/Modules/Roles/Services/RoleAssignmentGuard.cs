using Microsoft.EntityFrameworkCore;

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
}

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
		// Reading the role graph here (instead of the permission service) keeps this a
		// domain service with no other domain service injected. The query already knows
		// both scopes: null tenant = staff accounts, a tenant id = live memberships of it.
		return await FullAccessRoleQueries.IsFullAccessUserAsync(
			this._DbContext,
			actor.UserId,
			actor.TenantId,
			cancellationToken
		);
	}

	public async Task<bool> CanAssignRolesAsync(
		RoleAssignmentActor actor,
		IReadOnlyCollection<Guid> roleIds,
		CancellationToken cancellationToken = default
	) {
		if (roleIds.Count == 0) {
			return true;
		}

		var ids = roleIds.Distinct().ToList();
		var assignsFullAccess = await this._DbContext.Role
			.AnyAsync(p =>
				p.Id != null
				&& ids.Contains(p.Id.Value)
				&& p.IsFullAccess
				&& !p.IsDeleted,
				cancellationToken);

		if (!assignsFullAccess) {
			return true;
		}

		return await this.ActorHasFullAccessAsync(actor, cancellationToken);
	}
}
