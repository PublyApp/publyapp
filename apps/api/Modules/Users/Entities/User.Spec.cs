using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Users.Entities;

public sealed class UserSpec {
	[Fact]
	public void ItShouldDefaultToSuspendedWhenStatusIsNotExplicitlyAssigned() {
		var user = new User {
			Email = "default-status@example.com",
			Password = "hashed-password",
		};

		user.Status.Should().Be(UserStatus.Suspended);
	}

	[Theory]
	[InlineData("  Person@Example.COM ", "person@example.com")]
	[InlineData("person@example.com\t", "person@example.com")]
	public void ItShouldStoreTheAddressWithoutSpacesAroundAndInLowerCase(
		string typed, string expected
	) {
		var user = new User { Email = typed, Password = "hashed-password" };

		user.Email.Should().Be(expected);
	}
}
