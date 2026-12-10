using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Settings;

public sealed class PaginationSettingsSpec {
	[Fact]
	public void ItShouldTakeTheDefaultLimitFromTheEnvironment() {
		var settings = PaginationSettings.FromEnvironment(
			AppEnvironment.Instance
		);

		settings.DefaultLimit.Should().Be(
			AppEnvironment.Instance.PAGINATION_DEFAULT_LIMIT
		);
	}
}
