using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public abstract record FindTenantUsersResult {
	public sealed record Success(
		CursorPaginatedResult<TenantUserData> Data
	) : FindTenantUsersResult;

	public sealed record CursorNotFound(
		string Cursor
	) : FindTenantUsersResult;

	public sealed record InvalidSortId(
		string SortId
	) : FindTenantUsersResult;
}

public record FindTenantUsersAsStaffFilters(
	string? Search,
	IReadOnlySet<TenantUserStatus>? Status,
	// true = only full-access members, false = only the others; null = both.
	bool? FullAccess = null
);

public record FindTenantUsersAsStaffArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	FindTenantUsersAsStaffFilters? Filters
);

public class TenantUserData {
	public required User User { get; set; }
	public required UserAccount Account { get; set; }
	public bool IsFullAccess { get; set; }
	public List<string> Roles { get; set; } = [];
	// The roster list only: the same roles (by name) with their ids and kind, so a screen can
	// prefill an editor and name the seeded Owner and default roles in the viewer's language.
	public List<TenantUserRoleData> RoleItems { get; set; } = [];
}

public sealed record TenantUserRoleData(Guid Id, string Name, bool IsDefault, bool IsFullAccess);

public class TenantUserDetailsData {
	public required User User { get; set; }
	public required int CompanyCount { get; set; }
}

public record ExportTenantUsersArgs(
	string? Search,
	IReadOnlySet<TenantUserStatus>? Status,
	IReadOnlySet<Guid>? Ids,
	int Limit
);

public record TenantUserExportItem {
	public required string Email { get; init; }
	public string? FirstName { get; init; }
	public string? LastName { get; init; }
	public required List<string> Roles { get; init; }
	public required bool IsFullAccess { get; init; }
	public required TenantUserStatus Status { get; init; }
	public required DateTime CreatedAt { get; init; }
}

public interface ITenantUserQueryService {
	Task<FindTenantUsersResult> FindTenantUsersAsync(
		Guid tenantId,
		FindTenantUsersAsStaffArgs args,
		CancellationToken cancellationToken = default
	);
	Task<TenantUserData?> GetTenantUserByIdAsync(
		Guid tenantId,
		Guid userId,
		CancellationToken cancellationToken = default
	);
	Task<TenantUserDetailsData?> GetTenantUserDetailsForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	);
	Task<List<TenantUserExportItem>> FindExportRowsAsync(
		Guid tenantId,
		ExportTenantUsersArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public class TenantUserQueryService : ITenantUserQueryService {
	private readonly AppDbContext _DbContext;

	public TenantUserQueryService(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}


	public async Task<FindTenantUsersResult>
	FindTenantUsersAsync(
		Guid tenantId,
		FindTenantUsersAsStaffArgs args,
		CancellationToken cancellationToken = default
	) {
		var effectiveLimit = args.Limit
			?? AppEnvironment.DEFAULT_PAGE_LIMIT;
		var effectiveSortOrder = args.SortOrder ?? SortOrder.Desc;
		var effectiveSortId = args.SortId ?? "id";
		var isAsc = effectiveSortOrder == SortOrder.Asc;

		if (
			!this._BuildSortFieldHandlers(tenantId, cancellationToken).TryGetValue(
				effectiveSortId,
				out CursorSortFieldHandler<UserAccount>? handler
			)
		) {
			return new FindTenantUsersResult.InvalidSortId(
				effectiveSortId
			);
		}

		var query = TenantUserQueryService._ApplySearchAndStatusFilters(
			this._BuildLiveMembersQuery(tenantId),
			args.Filters?.Search?.Trim(),
			args.Filters?.Status
		);

		if (args.Filters?.FullAccess is { } wantsFullAccess) {
			query = query.Where(ua => this._DbContext.UserAccountRole.Any(uap =>
				uap.UserAccountId == ua.Id
				&& !uap.Role.IsDeleted
				&& uap.Role.IsFullAccess) == wantsFullAccess);
		}

		if (args.Cursor != Guid.Empty) {
			var cursorValue =
				await handler.GetCursorValue(args.Cursor);

			if (cursorValue is null) {
				return new FindTenantUsersResult
					.CursorNotFound(args.Cursor.ToString());
			}

			query = handler.ApplyFilter(query, cursorValue, isAsc);
		}

		var results = await handler.ApplyOrdering(query, isAsc)
			.Select(ua => new TenantUserData {
				User = ua.User,
				Account = ua,
				IsFullAccess = this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
				RoleItems = (
					from uap in this._DbContext.UserAccountRole
					join p in this._DbContext.Role on uap.RoleId equals p.Id
					where uap.UserAccountId == ua.Id && !p.IsDeleted
					orderby p.Name
					select new TenantUserRoleData(p.Id.GetValueOrDefault(), p.Name, p.IsDefault, p.IsFullAccess)
				).ToList()
			})
			.Take(effectiveLimit + 1)
			.ToListAsync(cancellationToken);
		// One role list per member (a second one would join to every role again): names come from it.
		foreach (var row in results) {
			row.Roles = row.RoleItems.ConvertAll(role => role.Name);
		}

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last()
				.User.GetRequiredId().ToString();
		}

		return new FindTenantUsersResult.Success(
			new CursorPaginatedResult<TenantUserData> {
				Data = results,
				NextCursor = nextCursor,
			}
		);
	}

	// One cursor-lookup query shared by every sort handler (they differ only by key).
	private IQueryable<UserAccount> _CursorLookupQuery(Guid tenantId) {
		return this._DbContext.UserAccount
			.AsNoTracking()
			.Where(x => x.TenantId == tenantId
				&& x.Scope == AccountScope.Tenant);
	}

	private Dictionary<string, CursorSortFieldHandler<UserAccount>>
	_BuildSortFieldHandlers(Guid tenantId, CancellationToken cancellationToken) {
		return new(StringComparer.OrdinalIgnoreCase) {
			["id"] = CursorSortFieldHandlerFactory.Create<UserAccount, Guid, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(tenantId),
				keySelector: x => x.UserId,
				idSelector: x => x.UserId,
				cancellationToken
			),
			["email"] = CursorSortFieldHandlerFactory.Create<UserAccount, string, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(tenantId),
				keySelector: x => x.User.Email,
				idSelector: x => x.UserId,
				cancellationToken
			),
			["status"] = CursorSortFieldHandlerFactory.Create<UserAccount, int, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(tenantId),
				keySelector: x => x.User.Status == UserStatus.Suspended ? 2 : x.Status == AccountStatus.Suspended ? 1 : 0,
				idSelector: x => x.UserId,
				cancellationToken
			),
			["is_full_access"] = CursorSortFieldHandlerFactory.Create<UserAccount, bool, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(tenantId),
				keySelector: x => this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == x.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
				idSelector: x => x.UserId,
				cancellationToken
			),
			["created_at"] = CursorSortFieldHandlerFactory.Create<UserAccount, DateTime, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(tenantId),
				keySelector: x => x.User.CreatedAt,
				idSelector: x => x.UserId,
				cancellationToken
			),
		};
	}

	public async Task<TenantUserData?> GetTenantUserByIdAsync(
		Guid tenantId,
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		return await (
			from ua in this._DbContext.UserAccount.AsNoTracking().Where(UserAccount.IsLiveTenantMembership)
			where ua.TenantId == tenantId
				&& ua.UserId == userId
				&& !ua.User.IsDeleted
			select new TenantUserData {
				User = ua.User,
				Account = ua,
				IsFullAccess = this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
				Roles = (
					from uap in this._DbContext.UserAccountRole
					join p in this._DbContext.Role on uap.RoleId equals p.Id
					where uap.UserAccountId == ua.Id && !p.IsDeleted
					orderby p.Name
					select p.Name
				).ToList()
			}
		).FirstOrDefaultAsync(cancellationToken);
	}

	public async Task<TenantUserDetailsData?> GetTenantUserDetailsForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		return await TenantUserDetailsQueries.GetForStaffAsync(
			this._DbContext,
			userId,
			cancellationToken
		);
	}

	public async Task<List<TenantUserExportItem>> FindExportRowsAsync(
		Guid tenantId,
		ExportTenantUsersArgs args,
		CancellationToken cancellationToken = default
	) {
		var query = TenantUserQueryService._ApplyExportFilters(this._BuildLiveMembersQuery(tenantId), args);

		return await (
			from ua in query
			orderby ua.User.CreatedAt descending, ua.UserId descending
			select new TenantUserExportItem {
				Email = ua.User.Email,
				FirstName = ua.User.FirstName,
				LastName = ua.User.LastName,
				Roles = (
					from uap in this._DbContext.UserAccountRole
					join p in this._DbContext.Role on uap.RoleId equals p.Id
					where uap.UserAccountId == ua.Id && !p.IsDeleted
					orderby p.Name
					select p.Name
				).ToList(),
				IsFullAccess = this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
				Status = UserAccount.GetTenantStatus(ua.User.Status, ua.Status),
				CreatedAt = ua.User.CreatedAt,
			}
		).Take(args.Limit).ToListAsync(cancellationToken);
	}

	private IQueryable<UserAccount> _BuildLiveMembersQuery(Guid tenantId) {
		return
			from ua in this._DbContext.UserAccount.AsNoTracking().Where(UserAccount.IsLiveTenantMembership)
			where ua.TenantId == tenantId
				&& !ua.User.IsDeleted
			select ua;
	}

	private static IQueryable<UserAccount> _ApplyExportFilters(
		IQueryable<UserAccount> query,
		ExportTenantUsersArgs args
	) {
		query = TenantUserQueryService._ApplySearchAndStatusFilters(
			query,
			args.Search,
			args.Status
		);

		if (args.Ids is { Count: > 0 } ids) {
			query = query.Where(ua => ids.Contains(ua.UserId));
		}

		return query;
	}

	// Search semantics: substring match (ILIKE %q%) for case-insensitive search by
	// name or email. The literal is escaped so a caller-supplied '%' or '_' cannot
	// widen the match beyond an actual substring (see EscapeLikePattern). Shared by
	// the list and the export so both filter identically.
	private static IQueryable<UserAccount> _ApplySearchAndStatusFilters(
		IQueryable<UserAccount> query,
		string? search,
		IReadOnlySet<TenantUserStatus>? statuses
	) {
		if (search is not null) {
			var pattern = $"%{LikePatternUtils.EscapeLikePattern(search)}%";
			query = query.Where(ua =>
				(ua.User.FirstName != null && EF.Functions.ILike(ua.User.FirstName, pattern, LikePatternUtils.LikeEscapeChar)) ||
				(ua.User.LastName != null && EF.Functions.ILike(ua.User.LastName, pattern, LikePatternUtils.LikeEscapeChar)) ||
				EF.Functions.ILike(ua.User.Email, pattern, LikePatternUtils.LikeEscapeChar)
			);
		}

		if (statuses is { Count: > 0 }) {
			var includesActive = statuses.Contains(TenantUserStatus.Active);
			var includesSuspended = statuses.Contains(TenantUserStatus.Suspended);
			var includesGloballySuspended = statuses.Contains(
				TenantUserStatus.GloballySuspended
			);

			// These are effective tenant-user statuses, not only persisted account statuses.
			query = query.Where(ua =>
				(includesGloballySuspended && ua.User.Status == UserStatus.Suspended)
				|| (includesSuspended
					&& ua.User.Status != UserStatus.Suspended
					&& ua.Status == AccountStatus.Suspended)
				|| (includesActive
					&& ua.User.Status != UserStatus.Suspended
					&& ua.Status != AccountStatus.Suspended)
			);
		}

		return query;
	}
}
