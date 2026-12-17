
using System.Text.Json;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using AppRoutes = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Testing.Helpers;
/// <summary>
/// Shared helpers for tenant suspension integration tests.
/// Provides methods to look up tenant IDs and perform
/// suspend/reactivate operations via the staff API.
/// </summary>
internal static class TenantTestHelper {
	private static readonly string _FindUrl =
		PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.Find
		);

	public static string GetFindUrl(
		string? cursor = null,
		int? limit = null,
		string? sortId = null,
		string? sortOrder = null,
		string? q = null,
		string? status = null,
		Guid? linkedUserId = null,
		string? includeDeleted = null
	) {
		var queryParams = new List<string>();

		if (limit.HasValue) {
			queryParams.Add($"limit={limit.Value}");
		}
		if (sortId is not null) {
			queryParams.Add($"sort_id={sortId}");
		}
		if (sortOrder is not null) {
			queryParams.Add($"sort_order={sortOrder}");
		}
		if (q is not null) {
			queryParams.Add($"q={q}");
		}
		if (status is not null) {
			queryParams.Add($"status={status}");
		}
		if (linkedUserId.HasValue) {
			queryParams.Add($"linked_user_id={linkedUserId.Value}");
		}
		if (includeDeleted is not null) {
			queryParams.Add($"include_deleted={includeDeleted}");
		}

		var url = queryParams.Count == 0
			? TenantTestHelper._FindUrl
			: TenantTestHelper._FindUrl + "?" + string.Join("&", queryParams);
		return CursorWalkAssertions.AppendCursor(url, cursor);
	}

	/// <summary>
	/// Finds a tenant ID by its name via GET /staff/tenants.
	/// Uses a deterministic sort (name asc) and limit=50 to
	/// avoid pagination surprises.
	/// </summary>
	public static async Task<Guid> GetTenantIdByNameAsync(
		HttpClient http,
		string staffToken,
		string tenantName,
		CancellationToken ct = default
	) {
		var url = TenantTestHelper.GetFindUrl(
			limit: 50,
			sortId: "name",
			sortOrder: "asc"
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(staffToken);

		using var response =
			await http.SendAsync(request, ct);
		response.EnsureSuccessStatusCode();

		var result = await response.Content
			.ReadFromJsonAsync<TenantListResponse>(ct);
		if (result is null) {
			throw new InvalidOperationException(
				"GET /staff/tenants returned null "
				+ "or unexpected JSON shape"
			);
		}

		var tenant = result.Data.FirstOrDefault(
			t => string.Equals(
				t.Name,
				tenantName,
				StringComparison.OrdinalIgnoreCase
			)
		);

		if (tenant is null) {
			var available = string.Join(
				", ",
				result.Data.Select(t => t.Name)
			);
			throw new InvalidOperationException(
				$"Tenant '{tenantName}' not found. "
				+ $"Available: [{available}]"
			);
		}

		return tenant.Id;
	}

	/// <summary>
	/// Logs in as the seeded staff admin and resolves the Acme tenant id.
	/// </summary>
	public static async Task<Guid> GetAcmeIdAsync(
		HttpClient http,
		TestAuthClient authClient,
		CancellationToken ct = default
	) {
		var staffToken = await authClient.LoginAsStaffAdminAsync(ct);
		return await TenantTestHelper.GetTenantIdByNameAsync(
			http,
			staffToken,
			SeedConstants.Tenants.AcmeName,
			ct
		);
	}

	/// <summary>
	/// Logs in as the seeded staff admin and resolves the TechStart tenant id.
	/// </summary>
	public static async Task<Guid> GetTechStartIdAsync(
		HttpClient http,
		TestAuthClient authClient,
		CancellationToken ct = default
	) {
		var staffToken = await authClient.LoginAsStaffAdminAsync(ct);
		return await TenantTestHelper.GetTenantIdByNameAsync(
			http,
			staffToken,
			SeedConstants.Tenants.TechStartName,
			ct
		);
	}

	/// <summary>
	/// Suspends a tenant via
	/// POST /staff/tenants/{id}/suspend.
	/// </summary>
	public static async Task<HttpResponseMessage>
	SuspendTenantAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.SuspendFn(
				tenantId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			url
		).WithSessionToken(staffToken);

		request.Content = JsonContent.Create(
			new { }
		);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Suspends a tenant with a reason via
	/// POST /staff/tenants/{id}/suspend.
	/// </summary>
	public static async Task<HttpResponseMessage>
	SuspendTenantWithReasonAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		string reason,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.SuspendFn(
				tenantId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			url
		).WithSessionToken(staffToken);

		request.Content = JsonContent.Create(
			new { reason }
		);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Reactivates a tenant via
	/// POST /staff/tenants/{id}/reactivate.
	/// </summary>
	public static async Task<HttpResponseMessage>
	ReactivateTenantAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.ReactivateFn(
				tenantId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			url
		).WithSessionToken(staffToken);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Builds the suspend URL for a given tenant ID.
	/// Useful when callers need custom request setup.
	/// </summary>
	public static string GetSuspendUrl(Guid tenantId) {
		return PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.SuspendFn(
				tenantId.ToString()
			)
		);
	}

	/// <summary>
	/// Builds the reactivate URL for a given tenant ID.
	/// </summary>
	public static string GetReactivateUrl(Guid tenantId) {
		return PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.ReactivateFn(
				tenantId.ToString()
			)
		);
	}

	/// <summary>
	/// Builds the restore URL for a tenant ID (string so malformed ids can be probed).
	/// </summary>
	public static string GetRestoreUrl(string tenantId) {
		return PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.RestoreFn(tenantId)
		);
	}

	/// <summary>
	/// Updates a tenant via
	/// PATCH /staff/tenants/{id}.
	/// </summary>
	public static async Task<HttpResponseMessage>
	UpdateTenantAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		object body,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.UpdateFn(
				tenantId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			url
		).WithSessionToken(staffToken);

		request.Content = JsonContent.Create(body);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Deletes a tenant via
	/// DELETE /staff/tenants/{id}.
	/// </summary>
	public static async Task<HttpResponseMessage>
	DeleteTenantAsync(
		HttpClient http,
		string staffToken,
		Guid tenantId,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.DeleteFn(
				tenantId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Delete,
			url
		).WithSessionToken(staffToken);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Builds the update URL for a given tenant ID.
	/// </summary>
	public static string GetUpdateUrl(Guid tenantId) {
		return PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.UpdateFn(
				tenantId.ToString()
			)
		);
	}

	/// <summary>
	/// Builds the delete URL for a given tenant ID.
	/// </summary>
	public static string GetDeleteUrl(Guid tenantId) {
		return PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.DeleteFn(
				tenantId.ToString()
			)
		);
	}

	/// <summary>
	/// Creates a tenant via POST /staff/tenants.
	/// </summary>
	public static async Task<HttpResponseMessage>
	CreateTenantAsync(
		HttpClient http,
		string staffToken,
		JsonElement body,
		CancellationToken ct = default
	) {
		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.Create
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			url
		).WithSessionToken(staffToken);

		request.Content = JsonContent.Create(body);

		return await http.SendAsync(request, ct);
	}

	/// <summary>
	/// Seeds a tenant directly and returns its id. <paramref name="createdAt"/>
	/// uses the two-phase save the audit interceptor needs: insert stamps now,
	/// then a Modified save pins the requested value.
	/// </summary>
	public static async Task<Guid> SeedTenantAsync(
		ApiFixture fixture,
		string name,
		string? code = null,
		TenantStatus status = TenantStatus.Active,
		int maxUsers = 10,
		string? defaultLocale = null,
		DateTime? createdAt = null
	) {
		await using var db = fixture.OpenDb();

		var tenant = new Tenant {
			Name = name,
			Code = code ?? Guid.NewGuid().ToString("N")[..10],
			DefaultLocale = defaultLocale,
			Status = status,
			MaxUsers = maxUsers,
		};
		await db.Context.Tenant.AddAsync(tenant);
		await db.Context.SaveChangesAsync();
		var tenantId = tenant.GetRequiredId();

		if (createdAt is not null) {
			var tracked = await db.Context.Tenant
				.Where(candidate => candidate.Id == tenantId)
				.FirstAsync();
			tracked.CreatedAt = createdAt.Value;
			await db.Context.SaveChangesAsync();
		}

		return tenantId;
	}

	/// <summary>
	/// Seeds an active tenant directly into <paramref name="db"/> and returns its
	/// id. The name is <paramref name="namePrefix"/> plus a unique suffix.
	/// </summary>
	public static async Task<Guid> SeedTenantAsync(
		AppDbContext db,
		string namePrefix
	) {
		var tenant = new Tenant {
			Name = $"{namePrefix} {Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 10,
		};
		_ = db.Tenant.Add(tenant);
		_ = await db.SaveChangesAsync();
		return tenant.GetRequiredId();
	}

	/// <summary>
	/// Seeds a tenant plus an active admin holding the tenant full-access role.
	/// </summary>
	public static async Task<(Guid TenantId, Guid AdminUserId)>
	SeedTenantWithFullAccessAdminAsync(
		ApiFixture fixture,
		string tenantNamePrefix,
		string adminEmailPrefix,
		string adminFirstName = "Tenant",
		string adminLastName = "Admin"
	) {
		var (tenantId, adminUserId, _) = await TenantTestHelper._SeedTenantAdminAsync(
			fixture,
			tenantNamePrefix,
			adminEmailPrefix,
			adminFirstName,
			adminLastName,
			tenantFirst: true
		);

		return (tenantId, adminUserId);
	}

	/// <summary>
	/// Seeds a tenant with an active admin and a suspended peer, both holding the
	/// tenant full-access role.
	/// </summary>
	public static async Task<(Guid UserId, Guid TenantId)>
	SeedTenantAdminWithSuspendedPeerAsync(
		ApiFixture fixture,
		string tenantNamePrefix,
		string adminEmailPrefix,
		string peerEmailPrefix
	) {
		var (tenantId, adminUserId, _) = await TenantTestHelper._SeedTenantAdminAsync(
			fixture,
			tenantNamePrefix,
			adminEmailPrefix,
			"Tenant",
			"Admin",
			tenantFirst: false,
			peerEmailPrefix
		);

		return (adminUserId, tenantId);
	}

	private static async Task<(Guid TenantId, Guid AdminUserId, string Unique)>
	_SeedTenantAdminAsync(
		ApiFixture fixture,
		string tenantNamePrefix,
		string adminEmailPrefix,
		string adminFirstName,
		string adminLastName,
		bool tenantFirst,
		string? peerEmailPrefix = null
	) {
		var unique = Guid.NewGuid().ToString("N");
		var adminEmail = $"{adminEmailPrefix}-{unique}@example.com";
		var peerEmail = peerEmailPrefix is null
			? null
			: $"{peerEmailPrefix}-{unique}@example.com";

		if (tenantFirst) {
			var tenantId = await TenantTestHelper._SeedUniqueTenantAsync(
				fixture,
				tenantNamePrefix,
				unique
			);
			var adminUserId = await TenantUserTestHelper.SeedTenantUserAsync(
				fixture,
				tenantId,
				adminEmail,
				adminFirstName,
				adminLastName,
				fullAccess: true
			);
			if (peerEmail is not null) {
				_ = await TenantUserTestHelper.SeedTenantUserAsync(
					fixture,
					tenantId,
					peerEmail,
					"Suspended",
					"Peer",
					status: UserStatus.Suspended,
					fullAccess: true
				);
			}

			return (tenantId, adminUserId, unique);
		}

		var adminRowUserId = await TenantUserTestHelper.SeedTenantUserRowAsync(
			fixture,
			adminEmail,
			adminFirstName,
			adminLastName
		);
		Guid? peerRowUserId = null;
		if (peerEmail is not null) {
			peerRowUserId = await TenantUserTestHelper.SeedTenantUserRowAsync(
				fixture,
				peerEmail,
				"Suspended",
				"Peer",
				UserStatus.Suspended
			);
		}

		var memberFirstTenantId = await TenantTestHelper._SeedUniqueTenantAsync(
			fixture,
			tenantNamePrefix,
			unique
		);
		await TenantUserTestHelper.AttachTenantAccountAsync(
			fixture,
			memberFirstTenantId,
			adminRowUserId,
			fullAccess: true
		);
		if (peerRowUserId is not null) {
			await TenantUserTestHelper.AttachTenantAccountAsync(
				fixture,
				memberFirstTenantId,
				peerRowUserId.Value,
				fullAccess: true
			);
		}

		return (memberFirstTenantId, adminRowUserId, unique);
	}

	private static Task<Guid> _SeedUniqueTenantAsync(
		ApiFixture fixture,
		string tenantNamePrefix,
		string unique
	) {
		return TenantTestHelper.SeedTenantAsync(
			fixture,
			$"{tenantNamePrefix} {unique}",
			Guid.NewGuid().ToString("N")[..12],
			maxUsers: 100
		);
	}

	public static async Task SetUpdatedAtAsync(
		ApiFixture fixture,
		Guid tenantId,
		DateTime updatedAt
	) {
		await using var db = fixture.OpenDb();

		await db.Context.Database.ExecuteSqlRawAsync(
			"UPDATE tenants SET updated_at = {0} WHERE id = {1}",
			updatedAt,
			tenantId
		);
	}

	/// <summary>Swaps two tenant ids so the UUID v7 tiebreaker is exercised.</summary>
	public static Task SwapIdsAsync(
		ApiFixture fixture,
		Guid idA,
		Guid idB
	) {
		return SpecDbHelper.SwapIdsAsync<Tenant>(fixture, idA, idB);
	}

	// Response DTOs for tenant list deserialization
	private record TenantListResponse {
		public List<TenantListItem> Data { get; init; }
			= [];
		public string? NextCursor { get; init; }
	}

	private record TenantListItem {
		public Guid Id { get; init; }
		public string Name { get; init; } = string.Empty;
		public string? LogoUrl { get; init; }
		public int UsersCount { get; init; }
		public int MaxUsers { get; init; }
		public string Status { get; init; } = string.Empty;
	}
}
