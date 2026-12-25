using System.Globalization;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fakes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Audit;

using Xunit;

namespace PublyApp.Api.Modules.AuditLogs.Services;

public sealed class AuditLogQueryServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AuditLogQueryServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	// Each case: the zone, the fixed « now », then the first UTC instant of the
	// viewer's day and of the first of its last 30 days, today included.
	[Theory]
	// 01:00 local on 11 June (UTC+3).
	[InlineData("Indian/Antananarivo", "2019-06-10T22:00:00Z", "2019-06-10T21:00:00Z", "2019-05-12T21:00:00Z")]
	// The 30 days cross the spring change: the two midnights have two offsets.
	[InlineData("America/New_York", "2019-03-20T12:00:00Z", "2019-03-20T04:00:00Z", "2019-02-19T05:00:00Z")]
	// The 30 days cross the autumn change.
	[InlineData("America/New_York", "2019-11-10T03:00:00Z", "2019-11-09T05:00:00Z", "2019-10-11T04:00:00Z")]
	[InlineData(null, "2019-06-10T22:00:00Z", "2019-06-10T00:00:00Z", "2019-05-12T00:00:00Z")]
	[InlineData("Mars/Olympus", "2019-06-10T22:00:00Z", "2019-06-10T00:00:00Z", "2019-05-12T00:00:00Z")]
	public async Task ItShouldCountTodayAndLast30DaysFromTheStartOfTheViewersDays(
		string? timeZone,
		string nowUtc,
		string todayStart,
		string monthStart
	) {
		var before = await this._ReadCountsAsync(nowUtc, timeZone);

		foreach (var start in new[] { todayStart, monthStart }) {
			var firstInstant = AuditLogQueryServiceSpec._Utc(start);
			await this._SeedAsync(firstInstant);
			await this._SeedAsync(firstInstant.AddSeconds(-1));
		}

		var after = await this._ReadCountsAsync(nowUtc, timeZone);
		(after.Today - before.Today).Should().Be(1);
		// Today's first event, the last one of yesterday, and the month's first.
		(after.Last30Days - before.Last30Days).Should().Be(3);
		// The per-action rows cover the same 30 days; the whole history also
		// holds the older event.
		(AuditLogQueryServiceSpec._Failed(after.Last30DaysByAction)
			- AuditLogQueryServiceSpec._Failed(before.Last30DaysByAction)).Should().Be(3);
		(AuditLogQueryServiceSpec._Failed(after.ByAction)
			- AuditLogQueryServiceSpec._Failed(before.ByAction)).Should().Be(4);
	}

	private static int _Failed(IReadOnlyList<AuditLogActionCount> rows) {
		return rows
			.Where(row => row.Action == AuthAuditActions.Auth.Login.Failed)
			.Sum(row => row.Count);
	}

	private static DateTime _Utc(string value) {
		return DateTime.Parse(
			value, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal
		);
	}

	private async Task _SeedAsync(DateTime createdAt) {
		_ = await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId: null,
			AuthAuditActions.Auth.Login.Failed,
			createdAt: createdAt
		);
	}

	private async Task<AuditLogListCounts> _ReadCountsAsync(string nowUtc, string? timeZone) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var service = new AuditLogQueryService(
			dbContext,
			new FixedTimeProviderFake(new DateTimeOffset(AuditLogQueryServiceSpec._Utc(nowUtc)))
		);

		var result = await service.FindAsync(new FindAuditLogsArgs(
			Cursor: Guid.Empty,
			Limit: 1,
			SortId: null,
			SortOrder: null,
			UserId: null,
			Actions: null,
			TargetId: null,
			StartDate: null,
			EndDate: null,
			TimeZone: timeZone
		));

		return result.Should().BeOfType<FindAuditLogsResult.Success>().Subject.Counts;
	}
}
