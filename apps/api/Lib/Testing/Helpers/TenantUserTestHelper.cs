using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Users.Entities;

using RouteTable = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// Tenant-user list helpers: the staff URL builder and the member seeding shared
/// by the tenant-users and tenants list specs.
/// </summary>
internal static class TenantUserTestHelper {
	public static string GetFindUrl(
		Guid tenantId,
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? status = null,
		string? search = null
	) {
		return TenantUserTestHelper.GetFindUrl(
			tenantId.ToString(),
			cursor,
			limit,
			sortId,
			sortOrder,
			status,
			search
		);
	}

	public static string GetFindUrl(
		string tenantId,
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? status = null,
		string? search = null
	) {
		var basePath = PathUtils.Join(
			RouteTable.Staff.Root,
			RouteTable.Users.ForTenantAsStaff.RootFn(tenantId),
			RouteTable.Users.ForTenantAsStaff.Find
		);

		var queryParams = new List<string>();

		if (limit is not null) {
			queryParams.Add($"limit={limit}");
		}
		if (sortId is not null) {
			queryParams.Add($"sort_id={sortId}");
		}
		if (sortOrder is not null) {
			queryParams.Add($"sort_order={sortOrder}");
		}
		if (status is not null) {
			queryParams.Add($"status={status}");
		}
		if (search is not null) {
			queryParams.Add($"q={Uri.EscapeDataString(search)}");
		}

		var url = queryParams.Count > 0
			? $"{basePath}?{string.Join("&", queryParams)}"
			: basePath;
		return CursorWalkAssertions.AppendCursor(url, cursor);
	}

	/// <summary>
	/// Resolves a tenant member's id by email through the tenant-user list
	/// endpoint, using the first match on the first page.
	/// </summary>
	public static async Task<string> GetUserIdByEmailAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		string email
	) {
		var url = TenantUserTestHelper.GetFindUrl(tenantId, limit: 50);

		using var request = new HttpRequestMessage(HttpMethod.Get, url)
			.WithSessionToken(staffToken);

		using var response = await http.SendAsync(request);
		response.EnsureSuccessStatusCode();

		var result = await response.Content
			.ReadFromJsonAsync<CursorPaginatedResult<TenantUserListItem>>();
		if (result is null) {
			throw new InvalidOperationException(
				"Failed to deserialize tenant user list response"
			);
		}

		var user = result.Data.FirstOrDefault(candidate =>
			string.Equals(candidate.Email, email, StringComparison.OrdinalIgnoreCase)
		);
		if (user is null) {
			throw new InvalidOperationException(
				$"User with email '{email}' not found in tenant"
			);
		}

		return user.Id;
	}

	private sealed record TenantUserListItem {
		public string Id { get; init; } = string.Empty;
		public string Email { get; init; } = string.Empty;
	}

	/// <summary>
	/// Seeds a tenant member directly and returns its global user id. Every
	/// optional knob defaults to the plain active member the walk specs need.
	/// </summary>
	public static async Task<Guid> SeedTenantUserAsync(
		ApiFixture fixture,
		Guid tenantId,
		string? email = null,
		string firstName = "Walk",
		string lastName = "Fixture",
		UserStatus status = UserStatus.Active,
		bool isDeleted = false,
		bool fullAccess = false,
		DateTime? createdAt = null
	) {
		await using var db = fixture.OpenDb();

		var user = new User {
			Email = email ?? $"tenant-user-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			FirstName = firstName,
			LastName = lastName,
			Status = status,
			IsVerified = true,
		};
		await db.Context.User.AddAsync(user);
		await db.Context.SaveChangesAsync();
		var userId = user.GetRequiredId();

		if (createdAt is not null) {
			var tracked = await db.Context.User
				.Where(candidate => candidate.Id == userId)
				.FirstAsync();
			tracked.CreatedAt = createdAt.Value;
			await db.Context.SaveChangesAsync();
		}

		var account = UserAccount.CreateTenantAccount(userId, tenantId);
		await db.Context.UserAccount.AddAsync(account);
		if (isDeleted) {
			user.IsDeleted = true;
		}

		await db.Context.SaveChangesAsync();

		if (fullAccess) {
			await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(
				db.Context,
				tenantId,
				account.GetRequiredId()
			);
		}

		return userId;
	}

	/// <summary>Sets the membership and global-user states the status specs assert.</summary>
	public static async Task SetStatesAsync(
		ApiFixture fixture,
		Guid tenantId,
		string email,
		bool isMembershipSuspended,
		UserStatus userStatus
	) {
		await using var db = fixture.OpenDb();

		var membership = await db.Context.UserAccount
			.FirstAsync(account =>
				account.TenantId == tenantId
				&& account.Scope == AccountScope.Tenant
				&& account.User.Email == email
			);
		var user = await db.Context.User
			.FirstAsync(candidate => candidate.Email == email);

		membership.Status = isMembershipSuspended
			? AccountStatus.Suspended
			: AccountStatus.Active;
		user.Status = userStatus;

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Sets only the global user status.</summary>
	public static async Task SetStatusAsync(
		ApiFixture fixture,
		Guid userId,
		UserStatus status
	) {
		await using var db = fixture.OpenDb();

		var user = await db.Context.User
			.FirstAsync(candidate => candidate.Id == userId);
		user.Status = status;

		await db.Context.SaveChangesAsync();
	}

	/// <summary>Grants or withholds the tenant full-access role.</summary>
	public static async Task SetFullAccessAsync(
		ApiFixture fixture,
		Guid tenantId,
		Guid userId,
		bool fullAccess
	) {
		await using var db = fixture.OpenDb();

		var account = await db.Context.UserAccount
			.FirstAsync(candidate =>
				candidate.UserId == userId
				&& candidate.TenantId == tenantId
				&& candidate.Scope == AccountScope.Tenant
			);

		if (!fullAccess) {
			return;
		}

		await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(
			db.Context,
			tenantId,
			account.GetRequiredId()
		);
	}
}
