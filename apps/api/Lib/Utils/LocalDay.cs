namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// The viewer's calendar day as UTC instants. A calendar day is a
/// <see cref="DateTime"/> whose date only is read.
/// </summary>
public static class LocalDay {
	public const int MaxTimeZoneLength = 64;

	/// <summary>
	/// A missing zone, or one this server does not know, is the UTC day: the
	/// zone is a display hint, never a reason to fail the read.
	/// </summary>
	public static TimeZoneInfo ZoneOrUtc(string? timeZone) {
		return timeZone is not null
			&& TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var zone)
				? zone
				: TimeZoneInfo.Utc;
	}

	/// <summary>The calendar day it is in the zone at that instant.</summary>
	public static DateTime Of(DateTime utc, TimeZoneInfo zone) {
		return TimeZoneInfo.ConvertTimeFromUtc(utc, zone).Date;
	}

	/// <summary>
	/// The UTC instant the day starts: local midnight, or the first valid
	/// instant of the day when midnight does not exist (DST gap); the earlier
	/// of two midnights when it happens twice.
	/// </summary>
	public static DateTime StartUtc(DateTime day, TimeZoneInfo zone) {
		var localMidnight = DateTime.SpecifyKind(day.Date, DateTimeKind.Unspecified);
		while (zone.IsInvalidTime(localMidnight)) {
			localMidnight = localMidnight.AddMinutes(30);
		}

		var offset = zone.IsAmbiguousTime(localMidnight)
			? zone.GetAmbiguousTimeOffsets(localMidnight).Max()
			: zone.GetUtcOffset(localMidnight);
		// Clamped: the first and last representable days have no room to shift.
		var ticks = Math.Clamp(
			localMidnight.Ticks - offset.Ticks,
			DateTime.MinValue.Ticks,
			DateTime.MaxValue.Ticks
		);
		return new DateTime(ticks, DateTimeKind.Utc);
	}

	/// <summary>The last UTC instant of the day.</summary>
	public static DateTime EndUtc(DateTime day, TimeZoneInfo zone) {
		return day.Date == DateTime.MaxValue.Date
			? DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc)
			: LocalDay.StartUtc(day.AddDays(1), zone).AddTicks(-1);
	}
}
