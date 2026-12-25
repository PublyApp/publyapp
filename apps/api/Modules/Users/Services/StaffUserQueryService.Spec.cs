using System.Globalization;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.Users.Services;

public sealed class StaffUserQueryServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public StaffUserQueryServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldReturnTheWholeMatchingPageWhenNoLimitIsGiven() {
		var marker = $"pagesize-{Guid.NewGuid():N}";
		for (var index = 0; index < 3; index++) {
			await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture, $"{marker}-{index}@example.com", firstName: marker
			);
		}

		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var service = new StaffUserQueryService(dbContext);

		var result = await service.FindStaffUsersAsync(new FindStaffUsersArgs(
			Cursor: Guid.Empty,
			Limit: null,
			SortId: null,
			SortOrder: null,
			Filters: new FindStaffUsersFilters(Search: marker, Status: null)
		));

		var page = result.Should().BeOfType<FindStaffUsersResult.Success>()
			.Subject.Data;
		page.Data.Should().HaveCount(3);
		page.NextCursor.Should().BeNull();
	}

	// Each case: viewer zone, the fixed « now », and the sign-in instants
	// either side of the start of the viewer's day (UTC).
	[Theory]
	// 01:00 local on 11 June (UTC+3): the day started at 21:00Z on the 10th.
	[InlineData("Indian/Antananarivo", "2026-06-10T22:00:00Z", "2026-06-10T21:00:00Z", "2026-06-10T20:59:59Z")]
	// 23-hour day: starts 05:00Z while the UTC day started at 00:00Z.
	[InlineData("America/New_York", "2026-03-08T12:00:00Z", "2026-03-08T05:00:00Z", "2026-03-08T04:59:59Z")]
	// 25-hour day: starts at EDT midnight, 04:00Z.
	[InlineData("America/New_York", "2026-11-01T18:00:00Z", "2026-11-01T04:00:00Z", "2026-11-01T03:59:59Z")]
	// Midnight does not exist (clocks jump 00:00 to 01:00): the day starts at 01:00 local = 03:00Z.
	[InlineData("America/Sao_Paulo", "2018-11-04T15:00:00Z", "2018-11-04T03:00:00Z", "2018-11-04T02:59:59Z")]
	// Midnight happens twice: the day starts at the first one, 04:00Z.
	[InlineData("America/Havana", "2024-11-03T15:00:00Z", "2024-11-03T04:00:00Z", "2024-11-03T03:59:59Z")]
	public async Task ItShouldCountConnectedTodayFromTheStartOfTheViewersDay(
		string timeZone,
		string nowUtc,
		string insideDay,
		string beforeDay
	) {
		var marker = $"tz-{Guid.NewGuid():N}";
		await this._SeedSignedInAsync(marker, "in", StaffUserQueryServiceSpec._Utc(insideDay));
		await this._SeedSignedInAsync(marker, "out", StaffUserQueryServiceSpec._Utc(beforeDay));

		var connectedToday = await this._ReadConnectedTodayAsync(
			marker, new DateTimeOffset(StaffUserQueryServiceSpec._Utc(nowUtc)), timeZone
		);

		connectedToday.Should().Be(1);
	}

	[Theory]
	[InlineData(null)]
	[InlineData("America/Coyhaique2")]
	public async Task ItShouldKeepTheUtcDayWhenTheTimeZoneIsMissingOrUnknown(string? timeZone) {
		var marker = $"tz-{Guid.NewGuid():N}";
		await this._SeedSignedInAsync(marker, "in", StaffUserQueryServiceSpec._Utc("2026-06-10T00:00:00Z"));
		await this._SeedSignedInAsync(marker, "out", StaffUserQueryServiceSpec._Utc("2026-06-09T23:59:59Z"));

		var connectedToday = await this._ReadConnectedTodayAsync(
			marker, new DateTimeOffset(StaffUserQueryServiceSpec._Utc("2026-06-10T22:00:00Z")), timeZone: timeZone
		);

		connectedToday.Should().Be(1);
	}

	private static DateTime _Utc(string value) {
		return DateTime.Parse(
			value, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal
		);
	}

	private async Task _SeedSignedInAsync(string marker, string suffix, DateTime signedInAt) {
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-{suffix}@example.com", firstName: marker
		);
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		_ = await dbContext.User
			.Where(user => user.Id == userId)
			.ExecuteUpdateAsync(setters => setters.SetProperty(user => user.LastSignInAt, signedInAt));
	}

	private async Task<int> _ReadConnectedTodayAsync(
		string marker,
		DateTimeOffset now,
		string? timeZone
	) {
		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var service = new StaffUserQueryService(dbContext, new FixedTimeProvider(now));

		var result = await service.FindStaffUsersAsync(new FindStaffUsersArgs(
			Cursor: Guid.Empty,
			Limit: null,
			SortId: null,
			SortOrder: null,
			Filters: new FindStaffUsersFilters(Search: marker, Status: null, TimeZone: timeZone)
		));

		return result.Should().BeOfType<FindStaffUsersResult.Success>()
			.Subject.Counts.ConnectedToday;
	}

	private sealed class FixedTimeProvider : TimeProvider {
		private readonly DateTimeOffset _Now;

		public FixedTimeProvider(DateTimeOffset now) {
			this._Now = now;
		}

		public override DateTimeOffset GetUtcNow() {
			return this._Now;
		}
	}
}
