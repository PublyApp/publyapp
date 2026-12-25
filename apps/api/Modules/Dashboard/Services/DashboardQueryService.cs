using System.Globalization;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Dashboard.Services;

public record GetDashboardSeriesArgs(
	DateTime StartDate,
	DateTime EndDate,
	// IANA zone the days belong to; null or unknown = UTC.
	string? TimeZone = null
);

public record FindTopOrganisationsArgs(
	DateTime StartDate,
	DateTime EndDate,
	int Size,
	string? TimeZone = null
);

/// <summary>
/// One calendar day of a dashboard series, in the requested zone. The date is the wire
/// <c>YYYY-MM-DD</c> day, so the client never has to re-derive a timezone.
/// </summary>
public sealed class DashboardSeriesPoint {
	public required string Date { get; init; }
	public required int Value { get; init; }
}

/// <summary>
/// The active-organisations series, plus the day the lifecycle history starts:
/// <c>null</c> when nothing was ever recorded, otherwise the day of the
/// earliest transition in the requested zone. Days before it are not measured values (#2349).
/// </summary>
public sealed record ActiveTenantSeries(
	IReadOnlyList<DashboardSeriesPoint> Points,
	DateTime? RecordedSince
);

/// <summary>
/// One organisation in the ranking, with the number of audit events in the
/// window attributed to it.
/// </summary>
public sealed class TopOrganisationItem {
	public required Guid Id { get; init; }
	public required string Name { get; init; }
	public required int Count { get; init; }
}

public interface IDashboardQueryService {
	Task<IReadOnlyList<DashboardSeriesPoint>> GetAuditEventSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<IReadOnlyList<DashboardSeriesPoint>> GetSignInSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<IReadOnlyList<DashboardSeriesPoint>> GetFailedSignInSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<ActiveTenantSeries> GetActiveTenantSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<IReadOnlyList<DashboardSeriesPoint>> GetMemberSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<IReadOnlyList<DashboardSeriesPoint>> GetPendingInvitationSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default);

	Task<IReadOnlyList<TopOrganisationItem>> FindTopOrganisationsAsync(
		FindTopOrganisationsArgs args,
		CancellationToken cancellationToken = default);
}

[Service(ServiceLifetime.Scoped)]
public class DashboardQueryService : IDashboardQueryService {
	private readonly AppDbContext _DbContext;
	private readonly TimeProvider _TimeProvider;

	public DashboardQueryService(AppDbContext dbContext, TimeProvider? timeProvider = null) {
		this._DbContext = dbContext;
		this._TimeProvider = timeProvider ?? TimeProvider.System;
	}

	public Task<IReadOnlyList<DashboardSeriesPoint>>
		GetAuditEventSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		return this._GetDailySeriesAsync(args, action: null, cancellationToken);
	}

	public Task<IReadOnlyList<DashboardSeriesPoint>>
		GetSignInSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		return this._GetDailySeriesAsync(
			args,
			AuthAuditActions.Auth.Login.Succeeded,
			cancellationToken
		);
	}

	public Task<IReadOnlyList<DashboardSeriesPoint>>
		GetFailedSignInSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		return this._GetDailySeriesAsync(
			args,
			AuthAuditActions.Auth.Login.Failed,
			cancellationToken
		);
	}

	/// <summary>
	/// Organisations active at the end of each day, from the lifecycle
	/// history written by the <c>tenants_record_status_history</c> trigger.
	/// Zero-filled on purpose: a day where nothing changed still has a count.
	/// The days before <see cref="ActiveTenantSeries.RecordedSince"/> are not
	/// measured values — the caller must not present them as such.
	/// </summary>
	public async Task<ActiveTenantSeries>
		GetActiveTenantSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		var zone = LocalDay.ZoneOrUtc(args.TimeZone);
		var endExclusive = LocalDay.StartUtc(args.EndDate.AddDays(1), zone);

		// The first recorded transition is the day history starts. The baseline
		// row of the migration is dated then, never at the tenant's creation.
		var recordedSince = await this._DbContext.TenantStatusHistory
			.AsNoTracking()
			.MinAsync(
				history => (DateTime?)history.OccurredAt,
				cancellationToken
			);

		// Every transition up to the end of the window, oldest first. Rows
		// before the window are replayed too: they are what the first day's
		// state is built from.
		// ponytail: the whole history in memory (a few narrow rows per tenant).
		// If it grows past ~100k rows, read a per-tenant baseline row before
		// the window plus the window's rows only.
		var transitions = await (
			from history in this._DbContext.TenantStatusHistory
				.AsNoTracking()
			where history.OccurredAt < endExclusive
			orderby history.OccurredAt, history.Id
			select new {
				history.TenantId,
				history.Status,
				history.OccurredAt,
			}
		).ToListAsync(cancellationToken);

		var statusByTenant = new Dictionary<Guid, TenantLifecycleStatus>();
		var activeCount = 0;
		var cursor = 0;
		var points = new List<DashboardSeriesPoint>();

		for (var day = args.StartDate; day <= args.EndDate; day = day.AddDays(1)) {
			var dayEnd = LocalDay.StartUtc(day.AddDays(1), zone);
			while (cursor < transitions.Count
				&& transitions[cursor].OccurredAt < dayEnd
			) {
				var transition = transitions[cursor];
				var wasActive = statusByTenant.TryGetValue(
					transition.TenantId,
					out var previous
				) && previous == TenantLifecycleStatus.Active;
				var isActive = transition.Status == TenantLifecycleStatus.Active;

				if (wasActive != isActive) {
					activeCount += isActive ? 1 : -1;
				}

				statusByTenant[transition.TenantId] = transition.Status;
				cursor++;
			}

			points.Add(new DashboardSeriesPoint {
				Date = day.ToString(
					"yyyy-MM-dd",
					CultureInfo.InvariantCulture
				),
				Value = activeCount,
			});
		}

		return new ActiveTenantSeries(
			points,
			recordedSince is { } since ? LocalDay.Of(since, zone) : null
		);
	}

	/// <summary>
	/// Organisation members at the end of each day (#2355), rebuilt from
	/// the memberships' own timestamps: a tenant-scope account counts from its
	/// <c>CreatedAt</c> until the earliest of its own, its user's or its
	/// organisation's deletion. Suspended members count, like the card.
	/// Ceiling: the staff assign path revives a removed account's row
	/// (<c>DeletedAt</c> cleared, <c>CreatedAt</c> kept), so such a member is
	/// counted continuously from the first join.
	/// </summary>
	public async Task<IReadOnlyList<DashboardSeriesPoint>>
		GetMemberSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		var zone = LocalDay.ZoneOrUtc(args.TimeZone);
		var startUtc = LocalDay.StartUtc(args.StartDate, zone);
		var endExclusive = LocalDay.StartUtc(args.EndDate.AddDays(1), zone);

		// A table scan over the memberships overlapping the window: fine at
		// staff scale (two timestamps per row, no index serves them).
		// ponytail: rows in memory; past ~100k members, group the entries
		// and exits by day in SQL and read a baseline count before the window.
		var rows = await (
			from account in this._DbContext.UserAccount
				.AsNoTracking()
			join tenant in this._DbContext.Tenant
				.AsNoTracking()
				on account.TenantId equals tenant.Id
			where account.Scope == AccountScope.Tenant
				&& account.CreatedAt < endExclusive
				&& (!account.IsDeleted
					|| account.DeletedAt == null
					|| account.DeletedAt >= startUtc)
				&& (!account.User.IsDeleted
					|| account.User.DeletedAt == null
					|| account.User.DeletedAt >= startUtc)
				&& (!tenant.IsDeleted
					|| tenant.DeletedAt == null
					|| tenant.DeletedAt >= startUtc)
			select new {
				Enter = account.CreatedAt,
				AccountDeleted = account.IsDeleted,
				AccountDeletedAt = account.DeletedAt,
				AccountUpdatedAt = account.UpdatedAt,
				UserDeleted = account.User.IsDeleted,
				UserDeletedAt = account.User.DeletedAt,
				UserUpdatedAt = account.User.UpdatedAt,
				TenantDeleted = tenant.IsDeleted,
				TenantDeletedAt = tenant.DeletedAt,
				TenantUpdatedAt = tenant.UpdatedAt,
			}
		).ToListAsync(cancellationToken);

		var intervals = new List<StockInterval>(rows.Count);
		foreach (var row in rows) {
			intervals.Add(new StockInterval(
				row.Enter,
				DashboardQueryService._EarliestOf(
					DashboardQueryService._DeletionInstant(
						row.AccountDeleted,
						row.AccountDeletedAt,
						row.AccountUpdatedAt
					),
					DashboardQueryService._DeletionInstant(
						row.UserDeleted,
						row.UserDeletedAt,
						row.UserUpdatedAt
					),
					DashboardQueryService._DeletionInstant(
						row.TenantDeleted,
						row.TenantDeletedAt,
						row.TenantUpdatedAt
					)
				)
			));
		}

		return this._SweepStock(args, zone, intervals);
	}

	/// <summary>
	/// Organisation invitations pending at the end of each day (#2355):
	/// created, and not yet accepted, revoked, expired or deleted, in an
	/// organisation not yet deleted. Same definition as the tenants read's
	/// <c>PendingInvitations</c>; suspended organisations count.
	/// </summary>
	public async Task<IReadOnlyList<DashboardSeriesPoint>>
		GetPendingInvitationSeriesAsync(
		GetDashboardSeriesArgs args,
		CancellationToken cancellationToken = default
	) {
		var zone = LocalDay.ZoneOrUtc(args.TimeZone);
		var startUtc = LocalDay.StartUtc(args.StartDate, zone);
		var endExclusive = LocalDay.StartUtc(args.EndDate.AddDays(1), zone);

		// Table scan, as for the members: fine at staff scale.
		var rows = await (
			from invitation in this._DbContext.Invitation
				.AsNoTracking()
			join tenant in this._DbContext.Tenant
				.AsNoTracking()
				on invitation.TenantId equals tenant.Id
			where invitation.Scope == InvitationScope.Tenant
				&& invitation.CreatedAt < endExclusive
				&& invitation.ExpiresAt >= startUtc
				&& (!tenant.IsDeleted
					|| tenant.DeletedAt == null
					|| tenant.DeletedAt >= startUtc)
			select new {
				Enter = invitation.CreatedAt,
				invitation.ExpiresAt,
				invitation.Status,
				invitation.AcceptedAt,
				invitation.RevokedAt,
				InvitationDeleted = invitation.IsDeleted,
				InvitationDeletedAt = invitation.DeletedAt,
				InvitationUpdatedAt = invitation.UpdatedAt,
				TenantDeleted = tenant.IsDeleted,
				TenantDeletedAt = tenant.DeletedAt,
				TenantUpdatedAt = tenant.UpdatedAt,
			}
		).ToListAsync(cancellationToken);

		var intervals = new List<StockInterval>(rows.Count);
		foreach (var row in rows) {
			DateTime? accepted = row.Status == InvitationStatus.Accepted
				? row.AcceptedAt ?? row.InvitationUpdatedAt
				: null;
			DateTime? revoked = row.Status == InvitationStatus.Revoked
				? row.RevokedAt ?? row.InvitationUpdatedAt
				: null;

			intervals.Add(new StockInterval(
				row.Enter,
				DashboardQueryService._EarliestOf(
					accepted,
					revoked,
					DashboardQueryService._DeletionInstant(
						row.InvitationDeleted,
						row.InvitationDeletedAt,
						row.InvitationUpdatedAt
					),
					DashboardQueryService._DeletionInstant(
						row.TenantDeleted,
						row.TenantDeletedAt,
						row.TenantUpdatedAt
					),
					// Expiry is exclusive (expired AT ExpiresAt), the other
					// exits inclusive: one tick earlier makes the single
					// "gone when leave < T" test right for both.
					row.ExpiresAt.AddTicks(-1)
				)
			));
		}

		return this._SweepStock(args, zone, intervals);
	}

	/// <summary>The events of one day of the window (1 = its first day).</summary>
	private sealed record DailyCount(int DayNumber, int Count);

	/// <summary>
	/// One row of a stock series: present from <see cref="Enter"/> (inclusive)
	/// and gone as soon as <see cref="Leave"/> is before the day's end instant.
	/// </summary>
	private readonly record struct StockInterval(
		DateTime Enter,
		DateTime? Leave
	);

	/// <summary>
	/// A soft delete's instant: its <c>DeletedAt</c>, or the last update when a
	/// raw write flagged the row without stamping it.
	/// </summary>
	private static DateTime? _DeletionInstant(
		bool isDeleted,
		DateTime? deletedAt,
		DateTime updatedAt
	) {
		if (!isDeleted) {
			return null;
		}

		return deletedAt ?? updatedAt;
	}

	private static DateTime? _EarliestOf(params DateTime?[] instants) {
		DateTime? earliest = null;
		foreach (var instant in instants) {
			if (instant is { } value
				&& (earliest is null || value < earliest)
			) {
				earliest = value;
			}
		}

		return earliest;
	}

	/// <summary>
	/// Counts, for each day, the intervals present at the day's end
	/// instant T(D) = min(start of D+1, now): only the current day is clamped,
	/// so its point is the live figure. Zero-filled.
	/// </summary>
	private IReadOnlyList<DashboardSeriesPoint> _SweepStock(
		GetDashboardSeriesArgs args,
		TimeZoneInfo zone,
		List<StockInterval> intervals
	) {
		var now = this._TimeProvider.GetUtcNow().UtcDateTime;
		var enters = intervals
			.Select(interval => interval.Enter)
			.Order()
			.ToList();
		var leaves = new List<DateTime>();
		foreach (var interval in intervals) {
			if (interval.Leave is { } leave) {
				leaves.Add(leave < interval.Enter ? interval.Enter : leave);
			}
		}
		leaves.Sort();

		var points = new List<DashboardSeriesPoint>();
		var enterCursor = 0;
		var leaveCursor = 0;
		for (var day = args.StartDate; day <= args.EndDate; day = day.AddDays(1)) {
			var dayEnd = LocalDay.StartUtc(day.AddDays(1), zone);
			var instant = dayEnd < now ? dayEnd : now;
			while (enterCursor < enters.Count
				&& enters[enterCursor] < instant
			) {
				enterCursor++;
			}
			while (leaveCursor < leaves.Count
				&& leaves[leaveCursor] < instant
			) {
				leaveCursor++;
			}

			points.Add(new DashboardSeriesPoint {
				Date = day.ToString(
					"yyyy-MM-dd",
					CultureInfo.InvariantCulture
				),
				Value = enterCursor - leaveCursor,
			});
		}

		return points;
	}

	/// <summary>
	/// One daily series over the audit log, optionally narrowed to a single
	/// action. Zero-filled on purpose: a day with no event is a real 0.
	/// </summary>
	private async Task<IReadOnlyList<DashboardSeriesPoint>>
		_GetDailySeriesAsync(
		GetDashboardSeriesArgs args,
		string? action,
		CancellationToken cancellationToken
	) {
		var zone = LocalDay.ZoneOrUtc(args.TimeZone);
		var startUtc = LocalDay.StartUtc(args.StartDate, zone);
		var endExclusive = LocalDay.StartUtc(args.EndDate.AddDays(1), zone);

		var days = new List<DateTime>();
		for (var day = args.StartDate; day <= args.EndDate; day = day.AddDays(1)) {
			days.Add(day);
		}
		var dayStarts = days.Select(day => LocalDay.StartUtc(day, zone)).ToArray();

		// Grouped on the exact instants the days start: a 23- or 25-hour day is
		// one bucket, and the database needs no zone data of its own.
		// DayNumber is 1-based: the last day started at or before the event.
		var dailyCounts = await this._DbContext.Database.SqlQuery<DailyCount>($"""
			SELECT width_bucket(created_at, {dayStarts}) AS "DayNumber",
				count(*)::int AS "Count"
			FROM audit_logs
			WHERE NOT is_deleted
				AND created_at >= {startUtc}
				AND created_at < {endExclusive}
				AND ({action}::text IS NULL OR action = {action})
			GROUP BY 1
			""").ToListAsync(cancellationToken);

		var values = new int[days.Count];
		foreach (var row in dailyCounts) {
			values[row.DayNumber - 1] = row.Count;
		}

		return days
			.Select((day, index) => new DashboardSeriesPoint {
				Date = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
				Value = values[index],
			})
			.ToList();
	}

	public async Task<IReadOnlyList<TopOrganisationItem>>
		FindTopOrganisationsAsync(
		FindTopOrganisationsArgs args,
		CancellationToken cancellationToken = default
	) {
		var zone = LocalDay.ZoneOrUtc(args.TimeZone);
		var startUtc = LocalDay.StartUtc(args.StartDate, zone);
		var endExclusive = LocalDay.StartUtc(args.EndDate.AddDays(1), zone);

		// Same attribution rule as the tenant activity feed
		// (TenantActivityQueryService): an audit row belongs to a tenant when
		// it targets it, or when its actor holds (or held) a Tenant-scope
		// account in it. One row counts once per tenant even when both hold.
		// ponytail: one correlated count per tenant; fine at staff-scale
		// tenant counts. If the tenant table grows past a few thousand, split
		// this into two grouped queries (target / actor) and merge by id.
		var ranking =
			from tenant in this._DbContext.Tenant
				.AsNoTracking()
			where !tenant.IsDeleted
			let eventCount = (
				from auditLog in this._DbContext.AuditLog
					.AsNoTracking()
				where !auditLog.IsDeleted
					&& auditLog.Id != null
					&& auditLog.CreatedAt >= startUtc
					&& auditLog.CreatedAt < endExclusive
					&& (
						auditLog.TargetId == tenant.Id
						|| this._DbContext.UserAccount.Any(
							account =>
								account.UserId == auditLog.UserId
								&& account.TenantId == tenant.Id
								&& account.Scope
									== AccountScope.Tenant
						)
					)
				select auditLog.Id
			).Count()
			where eventCount > 0
			orderby eventCount descending, tenant.Name
			select new TopOrganisationItem {
				Id = tenant.Id ?? Guid.Empty,
				Name = tenant.Name,
				Count = eventCount,
			};

		return await ranking
			.Take(args.Size)
			.ToListAsync(cancellationToken);
	}
}
