using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using RouteTable = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// A seeded invitation, with everything a spec needs to assert the wire body or the
/// generated link. <paramref name="ChangedAt"/> is the accepted/revoked timestamp the
/// seed wrote, so a spec can assert it round-trips.
/// </summary>
internal sealed record SeededStaffInvitation(
	Guid Id,
	string Email,
	string Token,
	Guid RoleId,
	string RoleName,
	Guid InvitedByUserId,
	DateTime ExpiresAt,
	DateTime ChangedAt
);

/// <summary>
/// Seeds invitation rows directly for the staff invitation read/action specs
/// (get details, get link, resend) without going through the create endpoint — the
/// specs need states the create endpoint cannot produce (accepted, revoked, expired)
/// and must not depend on its permission setup.
/// </summary>
internal static class InvitationTestHelper {
	public static async Task<SeededStaffInvitation> SeedStaffInvitationAsync(
		ApiFixture fixture,
		InvitationStatus status = InvitationStatus.Pending,
		DateTime? expiresAt = null
	) {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var role = await db.Role
			.Where(candidate => candidate.Scope == RoleScope.Staff && !candidate.IsDeleted)
			.OrderBy(candidate => candidate.Name)
			.FirstAsync();
		var inviter = await db.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.FirstAsync();

		var email = $"staff-invitation-{Guid.NewGuid():N}@example.com";
		var token = Guid.NewGuid().ToString("N")[..32];
		var changedAt = DateTime.UtcNow.AddMinutes(-1);
		var invitation = Invitation.CreateStaffInvitationWithRoles(
			email,
			[role.GetRequiredId()],
			inviter.GetRequiredId(),
			expiresAt ?? DateTime.UtcNow.AddDays(7),
			token
		);
		invitation.Status = status;
		if (status == InvitationStatus.Accepted) {
			invitation.AcceptedAt = changedAt;
		}

		if (status == InvitationStatus.Revoked) {
			invitation.RevokedAt = changedAt;
		}

		await db.Invitation.AddAsync(invitation);
		await db.SaveChangesAsync();

		return new SeededStaffInvitation(
			invitation.GetRequiredId(),
			email,
			token,
			role.GetRequiredId(),
			role.Name,
			inviter.GetRequiredId(),
			invitation.ExpiresAt,
			changedAt
		);
	}

	/// <summary>
	/// A tenant-scoped invitation. The staff read/action handlers must treat its id
	/// exactly like an unknown one (scope guard), so specs assert 404 on it.
	/// </summary>
	public static async Task<Guid> SeedTenantInvitationAsync(ApiFixture fixture) {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var tenant = await db.Tenant
			.Where(candidate => candidate.Name == SeedConstants.Tenants.AcmeName)
			.FirstAsync();
		var inviter = await db.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.FirstAsync();

		var invitation = Invitation.CreateTenantInvitationWithRoles(
			$"tenant-invitation-{Guid.NewGuid():N}@example.com",
			tenant.GetRequiredId(),
			[],
			inviter.GetRequiredId(),
			DateTime.UtcNow.AddDays(7),
			Guid.NewGuid().ToString("N")[..32]
		);
		await db.Invitation.AddAsync(invitation);
		await db.SaveChangesAsync();

		return invitation.GetRequiredId();
	}

	/// <summary>Seeds a staff invitation that expired one day ago.</summary>
	public static async Task<Guid> CreateExpiredStaffInvitationAsync(
		ApiFixture fixture,
		string email
	) {
		using IServiceScope scope = fixture.Factory.Services.CreateScope();
		AppDbContext dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();

		Role staffRole = await dbContext.Role
			.Where(role =>
				role.Scope == RoleScope.Staff
				&& !role.IsDeleted
			)
			.OrderBy(role => role.Name)
			.FirstAsync();
		User staffUser = await dbContext.User
			.Where(user => user.Email == SeedConstants.Staff.AdminEmail)
			.FirstAsync();

		Invitation invitation = Invitation.CreateStaffInvitationWithRoles(
			email,
			[staffRole.GetRequiredId()],
			staffUser.GetRequiredId(),
			DateTime.UtcNow.AddDays(-1),
			Guid.NewGuid().ToString("N")[..32]
		);

		_ = await dbContext.Invitation.AddAsync(invitation);
		_ = await dbContext.SaveChangesAsync();

		return invitation.GetRequiredId();
	}

	/// <summary>Marks an existing staff invitation accepted and stamps the time.</summary>
	public static async Task MarkStaffInvitationAcceptedAsync(
		ApiFixture fixture,
		Guid invitationId
	) {
		using IServiceScope scope = fixture.Factory.Services.CreateScope();
		AppDbContext dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();

		Invitation? invitation = await dbContext.Invitation
			.Where(inv => inv.Id == invitationId)
			.FirstOrDefaultAsync();
		_ = invitation.Should().NotBeNull();
		if (invitation is null) {
			return;
		}

		invitation.Status = InvitationStatus.Accepted;
		invitation.AcceptedAt = DateTime.UtcNow;

		_ = await dbContext.SaveChangesAsync();
	}

	/// <summary>
	/// Seeds a tenant invitation with the states the list specs read back:
	/// explicit tenant, optional roles, expiry and created/accept timestamps.
	/// </summary>
	public static async Task<Guid> SeedTenantInvitationForTenantAsync(
		ApiFixture fixture,
		Guid tenantId,
		string? email = null,
		List<Guid>? roleIds = null,
		DateTime? expiresAt = null,
		DateTime? createdAt = null,
		InvitationStatus status = InvitationStatus.Pending,
		DateTime? acceptedAt = null
	) {
		await using var db = fixture.OpenDb();

		var inviter = await db.Context.User
			.FirstAsync(user => user.Email == TestConstants.StaffAdminEmail);
		var invitation = Invitation.CreateTenantInvitationWithRoles(
			email ?? $"tenant-invitation-{Guid.NewGuid():N}@example.com",
			tenantId,
			roleIds ?? [],
			inviter.GetRequiredId(),
			expiresAt ?? DateTime.UtcNow.AddDays(7),
			Guid.NewGuid().ToString("N")[..32]
		);
		invitation.Status = status;
		if (acceptedAt is not null) {
			invitation.AcceptedAt = acceptedAt.Value;
		}

		await db.Context.Invitation.AddAsync(invitation);
		await db.Context.SaveChangesAsync();

		if (createdAt is not null) {
			await InvitationTestHelper.SetTimestampsAsync(
				fixture,
				invitation.GetRequiredId(),
				createdAt: createdAt
			);
		}

		return invitation.GetRequiredId();
	}

	/// <summary>Seeds a staff invitation with an explicit invitee, inviter and status.</summary>
	public static async Task<Guid> SeedStaffInvitationAsync(
		ApiFixture fixture,
		string email,
		Guid invitedByUserId,
		InvitationStatus status
	) {
		await using var db = fixture.OpenDb();

		var roleId = await db.Context.Role
			.Where(role => role.Scope == RoleScope.Staff && !role.IsDeleted)
			.Select(role => role.Id ?? Guid.Empty)
			.FirstAsync();
		var invitation = Invitation.CreateStaffInvitationWithRoles(
			email,
			[roleId],
			invitedByUserId,
			DateTime.UtcNow.AddDays(7),
			Guid.NewGuid().ToString("N")
		);
		invitation.Status = status;
		if (status == InvitationStatus.Accepted) {
			invitation.AcceptedAt = DateTime.UtcNow;
		}

		await db.Context.Invitation.AddAsync(invitation);
		await db.Context.SaveChangesAsync();

		return invitation.GetRequiredId();
	}

	/// <summary>Pins any invitation timestamp the walk specs order by.</summary>
	public static async Task SetTimestampsAsync(
		ApiFixture fixture,
		Guid invitationId,
		DateTime? createdAt = null,
		DateTime? expiresAt = null,
		DateTime? acceptedAt = null
	) {
		await using var db = fixture.OpenDb();

		var invitation = await db.Context.Invitation
			.Where(candidate => candidate.Id == invitationId)
			.FirstAsync();

		if (createdAt is not null) {
			invitation.CreatedAt = createdAt.Value;
		}
		if (expiresAt is not null) {
			invitation.ExpiresAt = expiresAt.Value;
		}
		if (acceptedAt is not null) {
			invitation.AcceptedAt = acceptedAt.Value;
		}

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Swaps two invitation ids so the UUID v7 tiebreaker is exercised.</summary>
	public static async Task SwapIdsAsync(
		ApiFixture fixture,
		Guid idA,
		Guid idB
	) {
		await using var db = fixture.OpenDb();
		var temp = Guid.NewGuid();

		await db.Context.Database.ExecuteSqlRawAsync(
			"UPDATE invitations SET id = {0} WHERE id = {1}",
			temp,
			idA
		);
		await db.Context.Database.ExecuteSqlRawAsync(
			"UPDATE invitations SET id = {0} WHERE id = {1}",
			idA,
			idB
		);
		await db.Context.Database.ExecuteSqlRawAsync(
			"UPDATE invitations SET id = {0} WHERE id = {1}",
			idB,
			temp
		);
	}

	/// <summary>Builds the per-tenant staff invitation list URL.</summary>
	public static string GetTenantFindUrl(
		Guid tenantId,
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? status = null,
		string? q = null
	) {
		return InvitationTestHelper.GetTenantFindUrl(
			tenantId.ToString(),
			cursor,
			limit,
			sortId,
			sortOrder,
			status,
			q
		);
	}

	/// <summary>Builds the per-tenant staff invitation list URL from a raw id.</summary>
	public static string GetTenantFindUrl(
		string tenantId,
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? status = null,
		string? q = null
	) {
		var basePath = PathUtils.Join(
			RouteTable.Staff.Root,
			RouteTable.Invitations.ForTenantAsStaff.RootFn(tenantId),
			RouteTable.Invitations.ForTenantAsStaff.Find
		);

		var queryParams = new List<string>();

		if (cursor is not null) {
			queryParams.Add($"cursor={Uri.EscapeDataString(cursor)}");
		}
		if (limit is not null) {
			queryParams.Add($"limit={limit}");
		}
		if (sortId is not null) {
			queryParams.Add($"sort_id={Uri.EscapeDataString(sortId)}");
		}
		if (sortOrder is not null) {
			queryParams.Add($"sort_order={Uri.EscapeDataString(sortOrder)}");
		}
		if (status is not null) {
			queryParams.Add($"status={Uri.EscapeDataString(status)}");
		}
		if (q is not null) {
			queryParams.Add($"q={Uri.EscapeDataString(q)}");
		}

		return queryParams.Count > 0
			? $"{basePath}?{string.Join("&", queryParams)}"
			: basePath;
	}
}
