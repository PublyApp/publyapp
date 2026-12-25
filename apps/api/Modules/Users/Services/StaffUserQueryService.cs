using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public class StaffUserData {
	public required User User { get; set; }
	// Full access is carried by a protected system role, never a level.
	public bool IsFullAccess { get; set; }

	// Assigned role names, loaded in one batched query per page (no N+1): the
	// « Rôles » column reads them as pills.
	public List<string> Roles { get; set; } = [];

	// Still-valid sessions of this member (loaded in one batched query per page).
	public int OpenSessions { get; set; }

	// Most recent sign-in (impersonation sessions excluded); null = never signed in.
	public DateTime? LastSignInAt { get; set; }

	// Who sent the accepted staff invitation for this e-mail; null when the member
	// was not created through an invitation.
	public string? InvitedByName { get; set; }
}

public sealed record StaffUserCounts(
	int Total,
	int Active,
	int Suspended,
	int FullAccess,
	int StandardAccess,
	int ConnectedToday,
	int OpenSessions,
	IReadOnlyList<StaffRoleCount> RoleCounts
);

public abstract record FindStaffUsersResult {
	public sealed record Success(
		CursorPaginatedResult<StaffUserData> Data,
		StaffUserCounts Counts
	) : FindStaffUsersResult;

	public sealed record CursorNotFound(
		string Cursor
	) : FindStaffUsersResult;

	public sealed record InvalidSortId(
		string SortId
	) : FindStaffUsersResult;
}

public sealed record FindStaffUsersFilters(
	string? Search,
	IReadOnlySet<UserStatus>? Status,
	Guid? ExcludeRoleId = null,
	// true = only full-access members, false = only the others; null = both.
	bool? FullAccess = null,
	// IANA zone of the viewer: « connected today » starts at its local midnight.
	// null = the UTC day (a front that does not send the zone yet).
	string? TimeZone = null
);

public sealed record FindStaffUsersArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	FindStaffUsersFilters? Filters
);

public interface IStaffUserQueryService {
	Task<StaffUserData?> GetStaffUserUserByIdAsync(Guid userId, CancellationToken cancellationToken = default);
	Task<int> CountStaffUsersAsync(CancellationToken cancellationToken = default);
	Task<FindStaffUsersResult> FindStaffUsersAsync(
		FindStaffUsersArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public class StaffUserQueryService : IStaffUserQueryService {
	private readonly AppDbContext _DbContext;
	private readonly TimeProvider _TimeProvider;

	public StaffUserQueryService(AppDbContext dbContext, TimeProvider? timeProvider = null) {
		this._DbContext = dbContext;
		this._TimeProvider = timeProvider ?? TimeProvider.System;
	}

	public async Task<StaffUserData?> GetStaffUserUserByIdAsync(
		Guid userId,
		CancellationToken cancellationToken = default
	) {
		// NOTE: We intentionally do NOT filter out suspended staff users here.
		// Staff must be able to view a suspended user to be able to reactivate them
		// (and to audit "who is suspended and why"). Soft-deleted records remain hidden.
		return await (
			from ua in this._DbContext.UserAccount.AsNoTracking()
			where ua.UserId == userId
				&& ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
				&& !ua.User.IsDeleted
			select new StaffUserData {
				User = ua.User,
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

	public async Task<int> CountStaffUsersAsync(CancellationToken cancellationToken = default) {
		// For staff admin screens, we count all staff users (including suspended) so staff can
		// see who exists even if they are currently suspended. Soft-deleted records stay hidden.
		var query =
			from ua in this._DbContext.UserAccount
			where ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
				&& !ua.User.IsDeleted
			select ua.User;
		return await query.CountAsync(cancellationToken);
	}

	public async Task<FindStaffUsersResult> FindStaffUsersAsync(
		FindStaffUsersArgs args,
		CancellationToken cancellationToken = default
	) {
		// Staff discovery intentionally includes suspended users so admins can
		// search, audit, and reactivate them from the same list.
		var effectiveLimit = args.Limit ?? AppEnvironment.DEFAULT_PAGE_LIMIT;
		var effectiveSortId = args.SortId ?? "created_at";
		var isAsc = (args.SortOrder ?? SortOrder.Desc) == SortOrder.Asc;

		if (
			!this._BuildSortHandlers(cancellationToken).TryGetValue(
				effectiveSortId,
				out CursorSortFieldHandler<UserAccount>? handler
			)
		) {
			return new FindStaffUsersResult.InvalidSortId(
				effectiveSortId
			);
		}

		var query = this._ApplyFilters(this._StaffAccounts(), args.Filters);

		// The access-level facet ignores its own filter (like the role facet), so
		// both choices keep their whole-collection counts while one is selected.
		var (fullAccess, standardAccess) = await this._CountByAccessLevelAsync(
			query, cancellationToken
		);

		if (args.Filters?.FullAccess is { } wantsFullAccess) {
			query =
				from ua in query
				where this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess) == wantsFullAccess
				select ua;
		}

		var now = this._TimeProvider.GetUtcNow().UtcDateTime;
		var counts = await this._BuildCountsAsync(
			query, fullAccess, standardAccess, now,
			StaffUserQueryService._StartOfDayUtc(now, args.Filters?.TimeZone),
			cancellationToken
		);

		if (args.Cursor != Guid.Empty) {
			var cursorValue = await handler.GetCursorValue(args.Cursor);
			if (cursorValue is null) {
				return new FindStaffUsersResult.CursorNotFound(
					args.Cursor.ToString()
				);
			}

			query = handler.ApplyFilter(query, cursorValue, isAsc);
		}

		var results = await this._LoadPageAsync(
			handler.ApplyOrdering(query, isAsc), effectiveLimit, cancellationToken
		);

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			// Fetch one extra row so we can emit the next cursor without a separate count query.
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last().User.GetRequiredId().ToString();
		}

		await this._EnrichPageAsync(results, now, cancellationToken);

		return new FindStaffUsersResult.Success(
			new CursorPaginatedResult<StaffUserData> {
				Data = results,
				NextCursor = nextCursor,
			},
			counts
		);
	}

	// The UTC instant the viewer's current day started: local midnight, or the
	// first valid instant of the day when midnight does not exist (DST gap);
	// the earlier of two midnights when it happens twice. No zone = UTC day.
	private static DateTime _StartOfDayUtc(DateTime nowUtc, string? timeZone) {
		if (timeZone is null
			|| !TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var zone)
		) {
			return nowUtc.Date;
		}

		var localMidnight = TimeZoneInfo.ConvertTimeFromUtc(nowUtc, zone).Date;
		while (zone.IsInvalidTime(localMidnight)) {
			localMidnight = localMidnight.AddMinutes(30);
		}

		var offset = zone.IsAmbiguousTime(localMidnight)
			? zone.GetAmbiguousTimeOffsets(localMidnight).Max()
			: zone.GetUtcOffset(localMidnight);
		return DateTime.SpecifyKind(localMidnight - offset, DateTimeKind.Utc);
	}

	private IQueryable<UserAccount> _StaffAccounts() {
		return
			from ua in this._DbContext.UserAccount.AsNoTracking()
			where ua.Scope == AccountScope.Staff
				&& !ua.IsDeleted
				&& !ua.User.IsDeleted
			select ua;
	}

	private Dictionary<string, CursorSortFieldHandler<UserAccount>> _BuildSortHandlers(
		CancellationToken cancellationToken
	) {
		CursorSortFieldHandler<UserAccount> Sort<TKey>(
			System.Linq.Expressions.Expression<Func<UserAccount, TKey>> keySelector
		) where TKey : notnull {
			return CursorSortFieldHandlerFactory.Create<UserAccount, TKey, Guid>(
				cursorLookupQuery: this._StaffAccounts,
				keySelector: keySelector,
				idSelector: ua => ua.UserId,
				cancellationToken
			);
		}

		return new Dictionary<string, CursorSortFieldHandler<UserAccount>>(
			StringComparer.OrdinalIgnoreCase
		) {
			["created_at"] = Sort(ua => ua.User.CreatedAt),
			["updated_at"] = Sort(ua => ua.User.UpdatedAt),
			["email"] = Sort(ua => ua.User.Email),
			["first_name"] = Sort(ua => ua.User.FirstName ?? string.Empty),
			["last_name"] = Sort(ua => ua.User.LastName ?? string.Empty),
			["status"] = Sort(ua => ua.User.Status),
			["is_full_access"] = Sort(ua => this._DbContext.UserAccountRole.Any(uap =>
				uap.UserAccountId == ua.Id
				&& !uap.Role.IsDeleted
				&& uap.Role.IsFullAccess)),
		};
	}

	private IQueryable<UserAccount> _ApplyFilters(
		IQueryable<UserAccount> query,
		FindStaffUsersFilters? filters
	) {
		if (filters?.Search?.Trim() is { Length: > 0 } trimmed) {
			// Search is intentionally substring-based so staff can quickly find
			// records by partial email or name fragments.
			var pattern = $"%{LikePatternUtils.EscapeLikePattern(trimmed)}%";
			query =
				from ua in query
				where (ua.User.FirstName != null && EF.Functions.ILike(ua.User.FirstName, pattern, LikePatternUtils.LikeEscapeChar))
					|| (ua.User.LastName != null && EF.Functions.ILike(ua.User.LastName, pattern, LikePatternUtils.LikeEscapeChar))
					|| EF.Functions.ILike(ua.User.Email, pattern, LikePatternUtils.LikeEscapeChar)
				select ua;
		}

		if (filters?.Status is { Count: > 0 } statuses) {
			query =
				from ua in query
				where statuses.Contains(ua.User.Status)
				select ua;
		}

		if (filters?.ExcludeRoleId is { } excludeRoleId) {
			// By id, in the query: composes with search, status, cursor and page size.
			query =
				from ua in query
				where !this._DbContext.UserAccountRole.Any(
					uar => uar.UserAccountId == ua.Id && uar.RoleId == excludeRoleId
				)
				select ua;
		}

		return query;
	}

	private async Task<(int FullAccess, int StandardAccess)> _CountByAccessLevelAsync(
		IQueryable<UserAccount> query,
		CancellationToken cancellationToken
	) {
		var rows = await (
			from ua in query
			group ua by this._DbContext.UserAccountRole.Any(uap =>
				uap.UserAccountId == ua.Id
				&& !uap.Role.IsDeleted
				&& uap.Role.IsFullAccess) into g
			select new { IsFullAccess = g.Key, Count = g.Count() }
		).ToListAsync(cancellationToken);
		return (
			rows.Where(row => row.IsFullAccess).Sum(row => row.Count),
			rows.Where(row => !row.IsFullAccess).Sum(row => row.Count)
		);
	}

	private async Task<StaffUserCounts> _BuildCountsAsync(
		IQueryable<UserAccount> query,
		int fullAccess,
		int standardAccess,
		DateTime now,
		DateTime todayStart,
		CancellationToken cancellationToken
	) {
		// Facets cover the whole filtered collection (cursor and page size are
		// pagination only, never a filter).
		var facetRows = await (
			from ua in query
			group ua by ua.User.Status into g
			select new { Status = g.Key, Count = g.Count() }
		).ToListAsync(cancellationToken);

		// « Connectés aujourd'hui » is the members whose durable last sign-in
		// (users.last_sign_in_at, stamped at login, impersonation excluded) falls
		// since local midnight of the viewer's zone: a member who signed in and logged out still counts.
		// The open-session figure is the still-valid session rows.
		var filteredUserIds = query.Select(ua => ua.UserId);
		var openSessions = await (
			from session in this._DbContext.Session.AsNoTracking()
			where session.ExpiresAt > now
				&& filteredUserIds.Contains(session.UserId)
			select session
		).CountAsync(cancellationToken);
		var connectedToday = await query.CountAsync(
			ua => ua.User.LastSignInAt != null && ua.User.LastSignInAt >= todayStart,
			cancellationToken
		);

		return new StaffUserCounts(
			Total: facetRows.Sum(facet => facet.Count),
			Active: facetRows.Where(facet => facet.Status == UserStatus.Active).Sum(facet => facet.Count),
			Suspended: facetRows.Where(facet => facet.Status == UserStatus.Suspended).Sum(facet => facet.Count),
			FullAccess: fullAccess,
			StandardAccess: standardAccess,
			ConnectedToday: connectedToday,
			OpenSessions: openSessions,
			RoleCounts: await this._CountMembersPerRoleAsync(query, cancellationToken)
		);
	}

	// Members per role over the same filtered collection (a member holding
	// several roles counts once in each).
	private async Task<List<StaffRoleCount>> _CountMembersPerRoleAsync(
		IQueryable<UserAccount> query,
		CancellationToken cancellationToken
	) {
		var filteredAccountIds = query.Select(ua => ua.Id);
		var roleCountRows = await (
			from accountRole in this._DbContext.UserAccountRole.AsNoTracking()
			join role in this._DbContext.Role.AsNoTracking()
				on (Guid?)accountRole.RoleId equals role.Id
			where !role.IsDeleted
				&& filteredAccountIds.Contains((Guid?)accountRole.UserAccountId)
			group role by new { role.Id, role.Name } into g
			select new { g.Key.Id, g.Key.Name, Count = g.Count() }
		).ToListAsync(cancellationToken);
		return roleCountRows
			.Where(row => row.Id is not null)
			.Select(row => new StaffRoleCount(row.Id ?? Guid.Empty, row.Name, row.Count))
			.OrderByDescending(row => row.Count)
			.ThenBy(row => row.Name, StringComparer.OrdinalIgnoreCase)
			.ToList();
	}

	private Task<List<StaffUserData>> _LoadPageAsync(
		IQueryable<UserAccount> orderedQuery,
		int effectiveLimit,
		CancellationToken cancellationToken
	) {
		return (
			from ua in orderedQuery
			select new StaffUserData {
				User = ua.User,
				IsFullAccess = this._DbContext.UserAccountRole.Any(uap =>
					uap.UserAccountId == ua.Id
					&& !uap.Role.IsDeleted
					&& uap.Role.IsFullAccess),
			}
		)
			.Take(effectiveLimit + 1)
			.ToListAsync(cancellationToken);
	}

	// Batched lookups for the whole page, never one query per row.
	private async Task _EnrichPageAsync(
		List<StaffUserData> results,
		DateTime now,
		CancellationToken cancellationToken
	) {
		var pageUserIds = results
			.Select(staffUser => staffUser.User.GetRequiredId())
			.ToList();
		var roleNamesByUser = await this._LoadRoleNamesByUserAsync(pageUserIds, cancellationToken);
		var sessionsByUser = await this._LoadOpenSessionsByUserAsync(pageUserIds, now, cancellationToken);
		var inviterByEmail = await this._LoadInviterNamesByEmailAsync(
			results.Select(staffUser => staffUser.User.Email).ToList(),
			cancellationToken
		);

		foreach (var staffUser in results) {
			var userId = staffUser.User.GetRequiredId();
			if (roleNamesByUser.TryGetValue(userId, out var names)) {
				names.Sort(StringComparer.OrdinalIgnoreCase);
				staffUser.Roles = names;
			}

			// Durable column, stamped at sign-in: survives logout and session cleanup.
			staffUser.LastSignInAt = staffUser.User.LastSignInAt;
			if (sessionsByUser.TryGetValue(userId, out var open)) {
				staffUser.OpenSessions = open;
			}

			if (inviterByEmail.TryGetValue(staffUser.User.Email, out var inviterName)) {
				staffUser.InvitedByName = inviterName;
			}
		}
	}

	private async Task<Dictionary<Guid, List<string>>> _LoadRoleNamesByUserAsync(
		List<Guid> pageUserIds,
		CancellationToken cancellationToken
	) {
		var roleRows = await (
			from accountRole in this._DbContext.UserAccountRole.AsNoTracking()
			join account in this._DbContext.UserAccount.AsNoTracking()
				on (Guid?)accountRole.UserAccountId equals account.Id
			join role in this._DbContext.Role.AsNoTracking()
				on (Guid?)accountRole.RoleId equals role.Id
			where account.Scope == AccountScope.Staff
				&& pageUserIds.Contains(account.UserId)
				&& !role.IsDeleted
			select new {
				account.UserId,
				role.Name,
			}
		).ToListAsync(cancellationToken);

		return roleRows
			.GroupBy(row => row.UserId)
			.ToDictionary(
				group => group.Key,
				group => group.Select(row => row.Name).ToList()
			);
	}

	private async Task<Dictionary<Guid, int>> _LoadOpenSessionsByUserAsync(
		List<Guid> pageUserIds,
		DateTime now,
		CancellationToken cancellationToken
	) {
		var sessionRows = await (
			from session in this._DbContext.Session.AsNoTracking()
			where pageUserIds.Contains(session.UserId)
			group session by session.UserId into g
			select new {
				UserId = g.Key,
				Open = g.Count(session => session.ExpiresAt > now),
			}
		).ToListAsync(cancellationToken);
		return sessionRows.ToDictionary(row => row.UserId, row => row.Open);
	}

	// The latest accepted staff invitation sent to the member's e-mail
	// (users.email and invitations.email are both stored lower-cased).
	// A blank inviter name is omitted, so the caller keeps InvitedByName null.
	private async Task<Dictionary<string, string>> _LoadInviterNamesByEmailAsync(
		List<string> pageEmails,
		CancellationToken cancellationToken
	) {
		var inviterRows = await (
			from invitation in this._DbContext.Invitation.AsNoTracking()
			join inviter in this._DbContext.User.AsNoTracking()
				on invitation.InvitedByUserId equals inviter.Id
			where invitation.Scope == InvitationScope.Staff
				&& invitation.Status == InvitationStatus.Accepted
				&& pageEmails.Contains(invitation.Email)
			select new {
				invitation.Email,
				invitation.AcceptedAt,
				invitation.CreatedAt,
				inviter.FirstName,
				inviter.LastName,
			}
		).ToListAsync(cancellationToken);

		return inviterRows
			.GroupBy(row => row.Email)
			.Select(group => group
				.OrderByDescending(row => row.AcceptedAt ?? row.CreatedAt)
				.First())
			.Select(row => (
				row.Email,
				Name: $"{row.FirstName} {row.LastName}".Trim()
			))
			.Where(item => item.Name.Length > 0)
			.ToDictionary(item => item.Email, item => item.Name);
	}
}
