using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Posts.Handlers.Tenant;

public sealed class FindPostsForTenantQuerySpec {
	// The pagination validators read AppEnvironment and this class uses no fixture.
	static FindPostsForTenantQuerySpec() {
		AppEnvironment.Initialize();
	}

	[Fact]
	public void ItShouldAcceptASearchOfTwoHundredCharacters() {
		var result = new FindPostsForTenantQueryValidator().Validate(
			new FindPostsForTenantQuery { Search = new string('a', 200) }
		);

		result.IsValid.Should().BeTrue();
	}

	[Fact]
	public void ItShouldRefuseASearchOfTwoHundredAndOneCharacters() {
		var result = new FindPostsForTenantQueryValidator().Validate(
			new FindPostsForTenantQuery { Search = new string('a', 201) }
		);

		result.IsValid.Should().BeFalse();
	}
}
