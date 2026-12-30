using System.Runtime.CompilerServices;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.AuditLogs.Entities;

namespace PublyApp.Api.Modules.AuditLogs.Services;

public record FindAuditLogsArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	Guid? UserId,
	IReadOnlyList<string>? Actions,
	Guid? TargetId,
	DateTime? StartDate,
	DateTime? EndDate,
	string? Search = null,
	// Narrows to the events with no actor: the « (unknown) » actor facet.
	bool? UnknownActor = null,
	// IANA zone of the viewer: « today » and « last 30 days » are their local
	// days. null or unknown = the UTC day.
	string? TimeZone = null
);

public record ExportAuditLogsArgs(
	Guid? UserId,
	IReadOnlyList<string>? Actions,
	Guid? TargetId,
	DateTime? StartDate,
	DateTime? EndDate,
	// The export mirrors the list's filters: the search box and the
	// « (unknown) » actor facet narrow the exported rows too.
	string? Search = null,
	bool? UnknownActor = null
);

public abstract record FindAuditLogsResult {
	public sealed record Success(
		CursorPaginatedResult<AuditLogListItem> Data,
		int TotalCount,
		AuditLogListCounts Counts
	) : FindAuditLogsResult;

	public sealed record CursorNotFound(
		string Cursor
	) : FindAuditLogsResult;

	public sealed record InvalidSortId(
		string SortId
	) : FindAuditLogsResult;
}

public sealed record AuditLogActionCount(
	string Action,
	int Count
);

public sealed record AuditLogActorCount(
	Guid? UserId,
	string Name,
	int Count
);

/// <summary>
/// Facets behind the audit page's StatCards and its two panel groups. The
/// cards name fixed windows (« today », « 30 derniers jours ») and the actor
/// panel counts what the history holds, so the user's other filters never
/// rewrite the navigation offers. <see cref="ByAction"/> is the « Répartition
/// par type » offer: it counts the whole history when the request names no
/// period, and exactly the requested <c>start_date</c>/<c>end_date</c> window
/// when it does. <see cref="Last30DaysByAction"/> is always the 30-day window,
/// for the cards that name it.
/// </summary>
public sealed record AuditLogListCounts(
	int Today,
	int Last30Days,
	IReadOnlyList<AuditLogActionCount> Last30DaysByAction,
	IReadOnlyList<AuditLogActionCount> ByAction,
	IReadOnlyList<AuditLogActorCount> ByActor
);

public record AuditLogListItem {
	public required Guid Id { get; init; }
	/// <summary>Null when the event has no known actor (an unknown-account attempt).</summary>
	public Guid? UserId { get; init; }
	public required string UserName { get; init; }
	public required string UserEmail { get; init; }
	public required string Action { get; init; }
	public Guid? TargetId { get; init; }
	public string? IpAddress { get; init; }
	public required DateTime CreatedAt { get; init; }
}

public record AuditLogDetail {
	public required Guid Id { get; init; }
	/// <summary>Null when the event has no known actor (an unknown-account attempt).</summary>
	public Guid? UserId { get; init; }
	public required string UserName { get; init; }
	public required string UserEmail { get; init; }
	public required string Action { get; init; }
	public Guid? TargetId { get; init; }
	public string? Details { get; init; }
	public string? IpAddress { get; init; }
	public string? UserAgent { get; init; }
	public required DateTime CreatedAt { get; init; }
}

public record AuditLogExportItem {
	public required Guid Id { get; init; }
	public required string UserName { get; init; }
	public required string UserEmail { get; init; }
	public required string Action { get; init; }
	public Guid? TargetId { get; init; }
	public string? Details { get; init; }
	public string? IpAddress { get; init; }
	public string? UserAgent { get; init; }
	public required DateTime CreatedAt { get; init; }
}

public interface IAuditLogQueryService {
	Task<FindAuditLogsResult> FindAsync(
		FindAuditLogsArgs args,
		CancellationToken cancellationToken = default);

	Task<AuditLogDetail?> GetByIdAsync(
		Guid id,
		CancellationToken cancellationToken = default);

	ValueTask<IReadOnlyList<string>> GetDistinctActionsAsync(
		CancellationToken cancellationToken = default);

	Task<bool> ExportExceedsLimitAsync(
		ExportAuditLogsArgs args,
		CancellationToken cancellationToken = default);

	IAsyncEnumerable<AuditLogExportItem> ExportAsync(
		ExportAuditLogsArgs args,
		CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public class AuditLogQueryService : IAuditLogQueryService {
	private readonly AppDbContext _DbContext;
	private readonly TimeProvider _TimeProvider;

	public AuditLogQueryService(AppDbContext dbContext, TimeProvider? timeProvider = null) {
		this._DbContext = dbContext;
		this._TimeProvider = timeProvider ?? TimeProvider.System;
	}

	public async Task<FindAuditLogsResult> FindAsync(
		FindAuditLogsArgs args,
		CancellationToken cancellationToken = default
	) {
		var effectiveLimit = args.Limit
			?? AppEnvironment.DEFAULT_PAGE_LIMIT;
		var effectiveSortOrder =
			args.SortOrder ?? SortOrder.Desc;
		var effectiveSortId = args.SortId ?? "created_at";

		// Keys are public sort_id wire values, not C# property
		// names. Each handler keeps the cursor lookup, page
		// predicate, and ordering in one place so tie-breakers
		// stay consistent.
		var sortFieldHandlers =
			new Dictionary<string, CursorSortFieldHandler<AuditLog>>(
				StringComparer.OrdinalIgnoreCase
			) {
				["created_at"] = CursorSortFieldHandlerFactory.Create<AuditLog, DateTime, Guid?>(
					cursorLookupQuery: () => this._DbContext.AuditLog
						.AsNoTracking()
						.Where(auditLog => !auditLog.IsDeleted),
					keySelector: auditLog => auditLog.CreatedAt,
					idSelector: auditLog => auditLog.Id,
					cancellationToken
				),
			};

		if (!sortFieldHandlers.TryGetValue(
			effectiveSortId, out CursorSortFieldHandler<AuditLog>? handler
		)) {
			return new FindAuditLogsResult.InvalidSortId(
				effectiveSortId
			);
		}

		var query = this._BaseQuery();

		query = AuditLogQueryService._ApplyFilters(
			this._DbContext,
			query,
			args.UserId,
			args.Actions,
			args.TargetId,
			args.StartDate,
			args.EndDate,
			args.Search,
			args.UnknownActor ?? false
		);

		// Whole filtered collection, cursor excluded.
		var totalCount = await query.CountAsync(cancellationToken);
		var counts = await this._BuildCountsAsync(
			args.StartDate,
			args.EndDate,
			args.TimeZone,
			cancellationToken
		);

		if (args.Cursor != Guid.Empty) {
			var cursorValue =
				await handler.GetCursorValue(args.Cursor);
			if (cursorValue is null) {
				return new FindAuditLogsResult.CursorNotFound(
					args.Cursor.ToString()
				);
			}

			query = handler.ApplyFilter(
				query,
				cursorValue,
				effectiveSortOrder == SortOrder.Asc
			);
		}

		var orderedQuery = handler.ApplyOrdering(
			query,
			effectiveSortOrder == SortOrder.Asc
		);

		var projectedQuery =
			from a in orderedQuery
				.Take(effectiveLimit + 1)
			join u in this._DbContext.User
				.IgnoreQueryFilters()
				// Audit rows outlive soft-deleted users; keep
				// the historical actor visible when possible.
				on a.UserId equals u.Id
				into userJoin
			from u in userJoin.DefaultIfEmpty()
			select new AuditLogListItem {
				Id = a.Id ?? Guid.Empty,
				UserId = a.UserId,
				UserName = u == null
					? (a.UserId == null ? "(unknown)" : "(deleted user)")
					: u.FirstName != null
						|| u.LastName != null
						? ((u.FirstName ?? "")
							+ " "
							+ (u.LastName ?? ""))
							.Trim()
						: u.Email,
				UserEmail = u == null
					? "(unknown)"
					: u.Email,
				Action = a.Action,
				TargetId = a.TargetId,
				IpAddress = a.IpAddress,
				CreatedAt = a.CreatedAt
			};

		var results = await projectedQuery
			.ToListAsync(cancellationToken);

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last().Id.ToString();
		}

		return new FindAuditLogsResult.Success(
			new CursorPaginatedResult<AuditLogListItem> {
				Data = results,
				NextCursor = nextCursor,
			},
			totalCount,
			counts
		);
	}

	/// <summary>
	/// The StatCards' two time windows and the per-action / per-actor panel
	/// counters. The cards name fixed windows (« today », « 30 derniers
	/// jours ») and the actor panel counts what the history holds, so neither
	/// follows the user's filter. The <c>byAction</c> facet is the exception:
	/// when the request names a period it counts that period only, because it
	/// is the « Répartition par type » offer for the window on screen (see
	/// <see cref="AuditLogListCounts"/>).
	/// </summary>
	private async Task<AuditLogListCounts> _BuildCountsAsync(
		DateTime? startDate,
		DateTime? endDate,
		string? timeZone,
		CancellationToken cancellationToken
	) {
		var logs = this._BaseQuery();
		var zone = LocalDay.ZoneOrUtc(timeZone);
		var localToday = LocalDay.Of(this._TimeProvider.GetUtcNow().UtcDateTime, zone);
		var todayStart = LocalDay.StartUtc(localToday, zone);
		// 30 days with today included, like the front's « 30 derniers jours ».
		var monthStart = LocalDay.StartUtc(localToday.AddDays(-29), zone);

		var today = await logs.CountAsync(
			auditLog => auditLog.CreatedAt >= todayStart,
			cancellationToken
		);
		var last30DaysRows = await (
			from auditLog in logs
			where auditLog.CreatedAt >= monthStart
			group auditLog by auditLog.Action into grouped
			select new AuditLogActionCount(grouped.Key, grouped.Count())
		).ToListAsync(cancellationToken);

		var actionLogs = logs;
		if (startDate.HasValue) {
			actionLogs =
				from auditLog in actionLogs
				where auditLog.CreatedAt >= startDate.Value
				select auditLog;
		}
		if (endDate.HasValue) {
			actionLogs =
				from auditLog in actionLogs
				where auditLog.CreatedAt <= endDate.Value
				select auditLog;
		}

		var actionRows = await (
			from auditLog in actionLogs
			group auditLog by auditLog.Action into grouped
			select new AuditLogActionCount(grouped.Key, grouped.Count())
		).ToListAsync(cancellationToken);

		var actorRows = await (
			from auditLog in logs
			join user in this._DbContext.User.IgnoreQueryFilters()
				on auditLog.UserId equals user.Id into userJoin
			from user in userJoin.DefaultIfEmpty()
			group auditLog by new {
				auditLog.UserId,
				user.FirstName,
				user.LastName,
				user.Email,
			} into grouped
			select new {
				grouped.Key.UserId,
				grouped.Key.FirstName,
				grouped.Key.LastName,
				grouped.Key.Email,
				Count = grouped.Count(),
			}
		).ToListAsync(cancellationToken);

		var actors = new List<AuditLogActorCount>();
		foreach (var row in actorRows) {
			// Same display name as the list rows (deleted actor, name, else email).
			var name = row.UserId is null ? "(unknown)" : "(deleted user)";
			if (row.Email is not null) {
				name = row.FirstName is not null || row.LastName is not null
					? ((row.FirstName ?? "") + " " + (row.LastName ?? "")).Trim()
					: row.Email;
			}
			actors.Add(new AuditLogActorCount(row.UserId, name, row.Count));
		}

		actors.Sort((left, right) => {
			var byCount = right.Count.CompareTo(left.Count);
			return byCount != 0
				? byCount
				: string.Compare(left.Name, right.Name, StringComparison.OrdinalIgnoreCase);
		});

		return new AuditLogListCounts(
			Today: today,
			Last30Days: last30DaysRows.Sum(row => row.Count),
			Last30DaysByAction: last30DaysRows,
			ByAction: actionRows,
			// The panel is a shortcut list, not an exhaustive export: keep the
			// busiest actors and let the search find the rest.
			ByActor: [.. actors.Take(50)]
		);
	}

	public async Task<AuditLogDetail?> GetByIdAsync(
		Guid id,
		CancellationToken cancellationToken = default
	) {
		var detailQuery =
			from a in this._DbContext.AuditLog
				.AsNoTracking()
			where a.Id == id
				&& !a.IsDeleted
			join u in this._DbContext.User
				.IgnoreQueryFilters()
				// Audit rows outlive soft-deleted users; keep
				// the historical actor visible when possible.
				on a.UserId equals u.Id
				into userJoin
			from u in userJoin.DefaultIfEmpty()
			select new AuditLogDetail {
				Id = a.Id ?? Guid.Empty,
				UserId = a.UserId,
				UserName = u == null
					? (a.UserId == null ? "(unknown)" : "(deleted user)")
					: u.FirstName != null
						|| u.LastName != null
						? ((u.FirstName ?? "")
							+ " "
							+ (u.LastName ?? ""))
							.Trim()
						: u.Email,
				UserEmail = u == null
					? "(unknown)"
					: u.Email,
				Action = a.Action,
				TargetId = a.TargetId,
				Details = a.Details,
				IpAddress = a.IpAddress,
				UserAgent = a.UserAgent,
				CreatedAt = a.CreatedAt
			};

		return await detailQuery
			.FirstOrDefaultAsync(cancellationToken);
	}

	public ValueTask<IReadOnlyList<string>>
		GetDistinctActionsAsync(
		CancellationToken cancellationToken = default
	) {
		return ValueTask.FromResult(AuditActionsRegistry.All);
	}

	public async Task<bool> ExportExceedsLimitAsync(
		ExportAuditLogsArgs args,
		CancellationToken cancellationToken = default
	) {
		var limit = AppEnvironment.Instance
			.AUDIT_LOG_EXPORT_MAX_ROWS;

		var query = this._BaseQuery();

		query = AuditLogQueryService._ApplyFilters(
			this._DbContext,
			query,
			args.UserId,
			args.Actions,
			args.TargetId,
			args.StartDate,
			args.EndDate,
			args.Search,
			args.UnknownActor ?? false
		);

		var count = await query
			.Take(limit + 1)
			.CountAsync(cancellationToken);
		return count > limit;
	}

	public async IAsyncEnumerable<AuditLogExportItem>
		ExportAsync(
		ExportAuditLogsArgs args,
		[EnumeratorCancellation]
		CancellationToken cancellationToken = default
	) {
		var limit = AppEnvironment.Instance
			.AUDIT_LOG_EXPORT_MAX_ROWS;

		var query = this._BaseQuery();

		query = AuditLogQueryService._ApplyFilters(
			this._DbContext,
			query,
			args.UserId,
			args.Actions,
			args.TargetId,
			args.StartDate,
			args.EndDate,
			args.Search,
			args.UnknownActor ?? false
		);

		var baseQuery = (
			from auditLog in query
			orderby auditLog.CreatedAt descending,
				auditLog.Id descending
			select auditLog
		).Take(limit);

		var exportQuery =
			from a in baseQuery
			join u in this._DbContext.User
				.IgnoreQueryFilters()
				// Audit rows outlive soft-deleted users; keep
				// the historical actor visible when possible.
				on a.UserId equals u.Id
				into userJoin
			from u in userJoin.DefaultIfEmpty()
			select new AuditLogExportItem {
				Id = a.Id ?? Guid.Empty,
				UserName = u == null
					? (a.UserId == null ? "(unknown)" : "(deleted user)")
					: u.FirstName != null
						|| u.LastName != null
						? ((u.FirstName ?? "")
							+ " "
							+ (u.LastName ?? ""))
							.Trim()
						: u.Email,
				UserEmail = u == null
					? "(unknown)"
					: u.Email,
				Action = a.Action,
				TargetId = a.TargetId,
				Details = a.Details,
				IpAddress = a.IpAddress,
				UserAgent = a.UserAgent,
				CreatedAt = a.CreatedAt
			};

		await foreach (var item in exportQuery
			.AsAsyncEnumerable()
			.WithCancellation(cancellationToken)
		) {
			yield return item;
		}
	}

	private static IQueryable<AuditLog> _ApplyFilters(
		AppDbContext dbContext,
		IQueryable<AuditLog> query,
		Guid? userId,
		IReadOnlyList<string>? actions,
		Guid? targetId,
		DateTime? startDate,
		DateTime? endDate,
		string? search = null,
		bool unknownActor = false
	) {
		if (userId.HasValue) {
			query =
				from auditLog in query
				where auditLog.UserId == userId.Value
				select auditLog;
		}
		if (unknownActor) {
			query =
				from auditLog in query
				where auditLog.UserId == null
				select auditLog;
		}
		if (actions is { Count: > 0 }) {
			query =
				from auditLog in query
				where actions.Contains(auditLog.Action)
				select auditLog;
		}
		if (targetId.HasValue) {
			query =
				from auditLog in query
				where auditLog.TargetId == targetId.Value
				select auditLog;
		}
		if (startDate.HasValue) {
			query =
				from auditLog in query
				where auditLog.CreatedAt >= startDate.Value
				select auditLog;
		}
		if (endDate.HasValue) {
			query =
				from auditLog in query
				where auditLog.CreatedAt <= endDate.Value
				select auditLog;
		}
		if (!string.IsNullOrWhiteSpace(search)) {
			// The action and the address match the whole text; the actor matches word by word
			// on first name, last name or e-mail (the shared people rule).
			var trimmed = search.Trim();
			var pattern = $"%{LikePatternUtils.EscapeLikePattern(trimmed)}%";
			var actors = PersonNameSearch.Apply(
				dbContext.User.IgnoreQueryFilters(),
				trimmed,
				user => user.FirstName,
				user => user.LastName,
				user => user.Email
			);
			query =
				from auditLog in query
				where EF.Functions.ILike(auditLog.Action, pattern, LikePatternUtils.LikeEscapeChar)
					|| (auditLog.IpAddress != null
						&& EF.Functions.ILike(auditLog.IpAddress, pattern, LikePatternUtils.LikeEscapeChar))
					|| actors.Any(user => user.Id == auditLog.UserId)
				select auditLog;
		}
		return query;
	}

	private IQueryable<AuditLog> _BaseQuery() {
		return
			from auditLog in this._DbContext.AuditLog.AsNoTracking()
			where !auditLog.IsDeleted
				&& auditLog.Id != null
			select auditLog;
	}

}
