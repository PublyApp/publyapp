using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

using UserNs = PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Account.Services;

public sealed class AccountPasswordServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public AccountPasswordServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldKeepTheOldPasswordAndEverySessionWhenTheRevocationFails() {
		var (userId, currentSessionId, otherToken) = await this._SeedUserWithTwoSessionsAsync();
		string hashBefore;
		await using (var read = this._Fixture.OpenDb()) {
			hashBefore = (await read.Context.User.SingleAsync(u => u.Id == userId)).Password;
		}

		await using (var handle = this._Fixture.OpenDb()) {
			var service = new AccountPasswordService(
				handle.Context,
				new UserService(handle.Context),
				new FailingRevocationSessionService()
			);

			var act = async () => await service.ChangeOwnPasswordAsync(
				new ChangeOwnPasswordArgs(
					userId,
					currentSessionId,
					TestConstants.SeedPassword,
					"Brand-New-Passw0rd!"
				)
			);

			_ = await act.Should().ThrowAsync<InvalidOperationException>();
		}

		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		user.Password.Should().Be(hashBefore);
		PasswordUtils.VerifyPassword(TestConstants.SeedPassword, user.Password).Matches.Should().BeTrue();
		(await check.Context.Session.AnyAsync(s => s.Token == otherToken)).Should().BeTrue();
	}

	private async Task<(Guid UserId, Guid CurrentSessionId, string OtherToken)> _SeedUserWithTwoSessionsAsync() {
		await using var handle = this._Fixture.OpenDb();
		var db = handle.Context;
		var user = new UserNs.User {
			Email = $"pwd-atomic-{Guid.NewGuid():N}@example.com",
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = "Atomic",
			LastName = "Spec",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.User.Add(user);
		await db.SaveChangesAsync();
		var current = new Session {
			UserId = user.GetRequiredId(),
			Token = $"current-{Guid.NewGuid():N}",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
		};
		var other = new Session {
			UserId = user.GetRequiredId(),
			Token = $"other-{Guid.NewGuid():N}",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
		};
		db.Session.AddRange(current, other);
		await db.SaveChangesAsync();
		return (user.GetRequiredId(), current.Id ?? Guid.Empty, other.Token);
	}

	private sealed class FailingRevocationSessionService : ISessionService {
		public Task<Session> CreateSessionForUser(UserNs.User user, CancellationToken cancellationToken = default) {
			throw new NotSupportedException();
		}

		public Task<SessionData?> GetSessionByToken(string token, CancellationToken cancellationToken = default) {
			throw new NotSupportedException();
		}

		public Task<bool> RevokeRegularSessionForTokenAsync(string token, CancellationToken cancellationToken = default) {
			throw new NotSupportedException();
		}

		public Task<int> RevokeAllSessionsForUserAsync(Guid userId, CancellationToken cancellationToken = default) {
			throw new NotSupportedException();
		}

		public Task<int> RevokeOtherRegularSessionsForUserAsync(
			Guid userId,
			Guid keepSessionId,
			CancellationToken cancellationToken = default
		) {
			throw new InvalidOperationException("revocation failed");
		}
	}
}
