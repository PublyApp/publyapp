using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Services;

public sealed class SeededRoleNamesSpec {
	[Fact]
	public void ItShouldKnowTheOwnerAndDefaultNamesOfEveryLocale() {
		SeededRoleNames.AnyContains(SeededRoleNames.OwnerKey, "propri").Should().BeTrue();
		SeededRoleNames.AnyContains(SeededRoleNames.OwnerKey, "OWNER").Should().BeTrue();
		SeededRoleNames.AnyContains(SeededRoleNames.DefaultKey, "par défaut").Should().BeTrue();
		SeededRoleNames.AnyContains(SeededRoleNames.DefaultKey, "%").Should().BeFalse();
	}
}
