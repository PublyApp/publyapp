using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public abstract record FindTenantUserCompaniesResult {
	public sealed record Success(
		CursorPaginatedResult<TenantUserCompanyData> Data
	) : FindTenantUserCompaniesResult;

	public sealed record NotFound() : FindTenantUserCompaniesResult;

	public sealed record CursorNotFound(
		string Cursor
	) : FindTenantUserCompaniesResult;

	public sealed record InvalidSortId(
		string SortId
	) : FindTenantUserCompaniesResult;
}

public record FindTenantUserCompaniesForStaffArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	FindTenantUserCompaniesForStaffFilters? Filters
);

public record FindTenantUserCompaniesForStaffFilters(
	string? Search
);

public class TenantUserCompanyData {
	public required UserAccount Account { get; set; }
	public required Tenant Tenant { get; set; }
	public bool IsFullAccess { get; set; }
	public required UserStatus UserStatus { get; set; }
}

public interface ITenantUserCompanyQueryService {
	Task<bool> TenantUserExistsForCompanyActionsForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	);

	Task<FindTenantUserCompaniesResult> FindTenantUserCompaniesForStaffAsync(
		Guid userId,
		FindTenantUserCompaniesForStaffArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public class TenantUserCompanyQueryService : ITenantUserCompanyQueryService {
	private sealed class TenantUserCompanyQueryRow {
		public required UserAccount Account { get; init; }
		public required User User { get; init; }
		public required Tenant Tenant { get; init; }
		public required Guid TenantId { get; init; }
		public required Guid Id { get; init; }
	}

	private readonly AppDbContext _DbContext;

	public TenantUserCompanyQueryService(AppDbContext dbContext) {
		this._DbContext = dbContext;
	}


	public async Task<bool> TenantUserExistsForCompanyActionsForStaffAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		return await (
			from u in this._DbContext.User.AsNoTracking()
			where u.Id == userId
				&& !u.IsDeleted
				&& (
					from ua in this._DbContext.UserAccount.AsNoTracking()
					where ua.UserId == u.Id
						&& ua.Scope == AccountScope.Tenant
					select ua
				).Any()
			select u
		).AnyAsync(cancellationToken);
	}

	public async Task<FindTenantUserCompaniesResult>
	FindTenantUserCompaniesForStaffAsync(
		Guid userId,
		FindTenantUserCompaniesForStaffArgs args,
		CancellationToken cancellationToken = default
	) {
		var effectiveLimit = args.Limit
			?? AppEnvironment.Instance.PAGINATION_DEFAULT_LIMIT;
		var effectiveSortOrder = args.SortOrder ?? SortOrder.Desc;
		var effectiveSortId = args.SortId ?? "tenant_name";
		var isAsc = effectiveSortOrder == SortOrder.Asc;

		if (
			!this._BuildSortFieldHandlers(userId, cancellationToken).TryGetValue(
				effectiveSortId,
				out CursorSortFieldHandler<TenantUserCompanyQueryRow>? handler
			)
		) {
			return new FindTenantUserCompaniesResult.InvalidSortId(
				effectiveSortId
			);
		}

		var baseQuery =
			from ua in this._DbContext.UserAccount.AsNoTracking().Where(UserAccount.IsLiveTenantMembership)
			join u in this._DbContext.User.AsNoTracking()
				on ua.UserId equals u.Id
			join tenant in this._DbContext.Tenant.AsNoTracking()
				on ua.TenantId equals tenant.Id
			where ua.UserId == userId
				&& !u.IsDeleted
				&& !tenant.IsDeleted
			select new TenantUserCompanyQueryRow {
				Account = ua,
				User = u,
				Tenant = tenant,
				TenantId = ua.TenantId ?? Guid.Empty,
				Id = ua.TenantId ?? Guid.Empty,
			};

		// Route-resource existence is independent from cursor validity. Missing
		// tenant users must remain a 404; bad cursors for existing identities are
		// reported as 400 below.
		var hasTenantUserIdentity = await (
			from ua in this._DbContext.UserAccount.IgnoreQueryFilters()
			join u in this._DbContext.User.AsNoTracking()
				on ua.UserId equals u.Id
			where ua.UserId == userId
				&& ua.Scope == AccountScope.Tenant
				&& !u.IsDeleted
			select ua
		).AnyAsync(cancellationToken);

		if (!hasTenantUserIdentity) {
			return new FindTenantUserCompaniesResult.NotFound();
		}

		var query = TenantUserCompanyQueryService._ApplySearch(
			baseQuery,
			args.Filters?.Search?.Trim()
		);

		var hasAnyCompany =
			await baseQuery.AnyAsync(cancellationToken);
		if (!hasAnyCompany) {
			return args.Cursor != Guid.Empty
				? new FindTenantUserCompaniesResult
					.CursorNotFound(args.Cursor.ToString())
				: new FindTenantUserCompaniesResult.Success(
					new CursorPaginatedResult<TenantUserCompanyData> {
						Data = [],
						NextCursor = null,
					}
				);
		}

		if (args.Cursor != Guid.Empty) {
			var cursorValue =
				await handler.GetCursorValue(args.Cursor);

			if (cursorValue is null) {
				return new FindTenantUserCompaniesResult
					.CursorNotFound(args.Cursor.ToString());
			}

			query = handler.ApplyFilter(query, cursorValue, isAsc);
		}

		var results = await handler.ApplyOrdering(query, isAsc)
			.Take(effectiveLimit + 1)
			.ToListAsync(cancellationToken);

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last()
				.Tenant.GetRequiredId().ToString();
		}

		return new FindTenantUserCompaniesResult.Success(
			new CursorPaginatedResult<TenantUserCompanyData> {
				Data = results.Select(this._ToCompanyData).ToList(),
				NextCursor = nextCursor,
			}
		);
	}

	private static IQueryable<TenantUserCompanyQueryRow> _ApplySearch(
		IQueryable<TenantUserCompanyQueryRow> query,
		string? search
	) {
		if (string.IsNullOrEmpty(search)) {
			return query;
		}

		var searchPattern = $"%{LikePatternUtils.EscapeLikePattern(search)}%";
		return
			from row in query
			where EF.Functions.ILike(row.Tenant.Name, searchPattern, LikePatternUtils.LikeEscapeChar)
				|| EF.Functions.ILike(row.Tenant.Code, searchPattern, LikePatternUtils.LikeEscapeChar)
			select row;
	}

	private TenantUserCompanyData _ToCompanyData(TenantUserCompanyQueryRow row) {
		return new TenantUserCompanyData {
			Account = row.Account,
			Tenant = row.Tenant,
			IsFullAccess = this._DbContext.UserAccountRole.Any(uap =>
				uap.UserAccountId == row.Account.Id
				&& !uap.Role.IsDeleted
				&& uap.Role.IsFullAccess),
			UserStatus = row.User.Status,
		};
	}

	// One cursor-lookup query shared by every sort handler (they differ only by key).
	private IQueryable<TenantUserCompanyQueryRow> _CursorLookupQuery(Guid userId) {
		return this._DbContext.UserAccount
			.AsNoTracking()
			.Where(UserAccount.IsLiveTenantMembership)
			.Join(this._DbContext.Tenant.AsNoTracking(), ua => ua.TenantId, t => t.Id, (ua, t) => new TenantUserCompanyQueryRow {
				Account = ua,
				User = ua.User,
				Tenant = t,
				TenantId = ua.TenantId ?? Guid.Empty,
				Id = ua.TenantId ?? Guid.Empty,
			})
			.Where(ua => ua.Account.UserId == userId
				&& !ua.User.IsDeleted
				&& !ua.Tenant.IsDeleted);
	}

	private Dictionary<string, CursorSortFieldHandler<TenantUserCompanyQueryRow>>
	_BuildSortFieldHandlers(Guid userId, CancellationToken cancellationToken) {
		return new(StringComparer.OrdinalIgnoreCase) {
			["tenant_name"] = CursorSortFieldHandlerFactory.Create<TenantUserCompanyQueryRow, string, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(userId),
				keySelector: ua => ua.Tenant.Name,
				idSelector: ua => ua.Id,
				cancellationToken
			),
			["status"] = CursorSortFieldHandlerFactory.Create<TenantUserCompanyQueryRow, int, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(userId),
				keySelector: ua => ua.User.Status == UserStatus.Suspended ? 2 : ua.Account.Status == AccountStatus.Suspended ? 1 : 0,
				idSelector: ua => ua.Id,
				cancellationToken
			),
			["is_full_access"] = CursorSortFieldHandlerFactory.Create<TenantUserCompanyQueryRow, bool, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(userId),
				keySelector: ua => this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Account.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
				idSelector: ua => ua.Id,
				cancellationToken
			),
			["created_at"] = CursorSortFieldHandlerFactory.Create<TenantUserCompanyQueryRow, DateTime, Guid>(
				cursorLookupQuery: () => this._CursorLookupQuery(userId),
				keySelector: ua => ua.Account.CreatedAt,
				idSelector: ua => ua.Id,
				cancellationToken
			),
		};
	}
}
