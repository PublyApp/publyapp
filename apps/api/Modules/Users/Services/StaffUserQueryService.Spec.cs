using FluentAssertions;

using PublyApp.Api.Lib.Settings;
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
	public async Task ItShouldPageWithTheInjectedDefaultLimitWhenNoLimitIsGiven() {
		var marker = $"pagesize-{Guid.NewGuid():N}";
		for (var index = 0; index < 3; index++) {
			await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture, $"{marker}-{index}@example.com", firstName: marker
			);
		}

		await using var dbContext = await SpecDbHelper.CreateDbContextAsync(this._Fixture);
		var service = new StaffUserQueryService(
			dbContext,
			new PaginationSettings(DefaultLimit: 2)
		);

		var result = await service.FindStaffUsersAsync(new FindStaffUsersArgs(
			Cursor: Guid.Empty,
			Limit: null,
			SortId: null,
			SortOrder: null,
			Filters: new FindStaffUsersFilters(Search: marker, Status: null)
		));

		var page = result.Should().BeOfType<FindStaffUsersResult.Success>()
			.Subject.Data;
		page.Data.Should().HaveCount(2);
		page.NextCursor.Should().NotBeNull();
	}
}
