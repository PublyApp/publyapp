using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Entities;

// Permission names and descriptions are read from the code catalogue at request time
// (PermissionAsStaffService reads Translations from the runtime catalogue; the seeder only
// inserts missing keys). A wording change in code therefore reaches databases that are
// already filled, as long as no name column exists. This pins that premise.
public sealed class PermissionNamesNotStoredSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public PermissionNamesNotStoredSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldNotStoreAnyPermissionNameInTheDatabase() {
		await using var db = this._Fixture.OpenDb();

		var entity = db.Context.Model.FindEntityType(typeof(Permission));

		entity.Should().NotBeNull();
		entity!.GetProperties()
			.Select(p => p.Name)
			.Should()
			.NotContain(["Translations", "Name", "Description"]);
	}
}
