using FluentAssertions;

using Microsoft.AspNetCore.Http;

using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib.RateLimiting;

public sealed class ApiRateLimitPartitionKeysSpec {
	[Fact]
	public void ItShouldKeepAnImpersonationSessionOutOfTheOwnersCredentialBucket() {
		var userId = Guid.NewGuid();
		var owner = ApiRateLimitPartitionKeysSpec._Context(userId, impersonation: false);
		var otherOwnerSession = ApiRateLimitPartitionKeysSpec._Context(userId, impersonation: false);
		var impersonator = ApiRateLimitPartitionKeysSpec._Context(userId, impersonation: true);

		var ownerKey = ApiRateLimitPartitionKeys.GetValidatedUser(owner);

		ApiRateLimitPartitionKeys.GetValidatedUser(otherOwnerSession).Should().Be(ownerKey);
		ApiRateLimitPartitionKeys.GetValidatedUser(impersonator).Should().NotBe(ownerKey);
		ApiRateLimitPartitionKeys.GetValidatedUser(impersonator).Should().StartWith("impersonation:");
	}

	private static DefaultHttpContext _Context(Guid userId, bool impersonation) {
		var context = new DefaultHttpContext();
		ApiRateLimitPartitionKeys.SetValidatedSessionData(
			context,
			new SessionData {
				Session = new Session {
					Id = Guid.NewGuid(),
					UserId = userId,
					Token = "t",
					ExpiresAt = DateTime.UtcNow.AddDays(1),
					IsImpersonation = impersonation,
				},
				User = new User {
					Id = userId,
					Email = "x@example.com",
					Password = "x",
				},
			}
		);
		return context;
	}
}
