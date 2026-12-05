using FluentAssertions;

using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Services;

public sealed class UserLifecycleStateResolverSpec {
	private static User _User(UserStatus status) {
		return new User {
			Email = "someone@example.com",
			Password = "not-used",
			Status = status,
		};
	}

	[Fact]
	public async Task ItShouldReturnNotFoundWhenTheUserIsGone() {
		var result = await UserLifecycleStateResolver.ResolveAfterNoRowsAsync<string>(
			_ => Task.FromResult<User?>(null),
			expectsSuspended: true,
			notFound: () => "not-found",
			alreadyInTargetState: () => "already",
			unexpectedMessage: "should not throw",
			CancellationToken.None
		);

		result.Should().Be("not-found");
	}

	[Fact]
	public async Task ItShouldReturnAlreadyInTargetStateForASuspendedUser() {
		var result = await UserLifecycleStateResolver.ResolveAfterNoRowsAsync<string>(
			_ => Task.FromResult<User?>(UserLifecycleStateResolverSpec._User(UserStatus.Suspended)),
			expectsSuspended: true,
			notFound: () => "not-found",
			alreadyInTargetState: () => "already",
			unexpectedMessage: "should not throw",
			CancellationToken.None
		);

		result.Should().Be("already");
	}

	[Fact]
	public async Task ItShouldReturnAlreadyInTargetStateForAnActiveUser() {
		var result = await UserLifecycleStateResolver.ResolveAfterNoRowsAsync<string>(
			_ => Task.FromResult<User?>(UserLifecycleStateResolverSpec._User(UserStatus.Active)),
			expectsSuspended: false,
			notFound: () => "not-found",
			alreadyInTargetState: () => "already",
			unexpectedMessage: "should not throw",
			CancellationToken.None
		);

		result.Should().Be("already");
	}

	[Fact]
	public async Task ItShouldThrowWhenTheUserIsNotInTheExpectedState() {
		var act = async () => await UserLifecycleStateResolver.ResolveAfterNoRowsAsync<string>(
			_ => Task.FromResult<User?>(UserLifecycleStateResolverSpec._User(UserStatus.Active)),
			expectsSuspended: true,
			notFound: () => "not-found",
			alreadyInTargetState: () => "already",
			unexpectedMessage: "still matched preconditions",
			CancellationToken.None
		);

		await act.Should()
			.ThrowAsync<InvalidOperationException>()
			.WithMessage("still matched preconditions");
	}
}
