using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Services;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

// #2872: a login that verified the old password just before a reset (or an own-password
// change) must not open a session after it. The reset runs, for real and committed, at
// the exact moment the login is about to open its session.
public sealed class PasswordLoginRaceSpec : IClassFixture<ApiFixture> {
	private const string _NewPassword = "Brand-New-Passw0rd!";

	private readonly ApiFixture _Fixture;

	public PasswordLoginRaceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldOpenNoSessionWhenAResetCommitsBetweenTheCheckAndTheSessionInsert() {
		var (email, userId) = await this._SeedAsync(PasswordUtils.HashPassword(TestConstants.SeedPassword), resetToken: "reset-token-1");

		var response = await this._LoginRacingAsync(email, async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			var outcome = await scope.ServiceProvider.GetRequiredService<IPasswordResetService>()
				.ResetAsync(new ResetPasswordArgs(email, "reset-token-1", PasswordLoginRaceSpec._NewPassword));
			outcome.Should().BeOfType<PasswordResetOutcome.Success>();
		});

		await this._AssertRefusedAndNoSessionAsync(response, userId);
		await this._AssertPasswordIsAsync(userId, PasswordLoginRaceSpec._NewPassword);
	}

	[Fact]
	public async Task ItShouldOpenNoSessionWhenAnOwnPasswordChangeCommitsBetweenTheCheckAndTheSessionInsert() {
		var (email, userId) = await this._SeedAsync(PasswordUtils.HashPassword(TestConstants.SeedPassword));
		var currentSessionId = await this._SeedSessionAsync(userId);

		var response = await this._LoginRacingAsync(email, async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			var result = await scope.ServiceProvider.GetRequiredService<IAccountPasswordService>()
				.ChangeOwnPasswordAsync(new ChangeOwnPasswordArgs(
					userId,
					currentSessionId,
					TestConstants.SeedPassword,
					PasswordLoginRaceSpec._NewPassword
				));
			result.Should().BeOfType<ChangeOwnPasswordResult.Success>();
		});

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await using var check = this._Fixture.OpenDb();
		// Only the session that made the change survives.
		(await check.Context.Session.Where(s => s.UserId == userId).Select(s => s.Id).ToListAsync())
			.Should().Equal(currentSessionId);
		await this._AssertPasswordIsAsync(userId, PasswordLoginRaceSpec._NewPassword);
	}

	[Fact]
	public async Task ItShouldOpenNoSessionAndKeepTheResetHashWhenAResetCommitsDuringARehashingLogin() {
		var (email, userId) = await this._SeedAsync(LegacyPasswordHash.Create(TestConstants.SeedPassword), resetToken: "reset-token-3");

		var response = await this._LoginRacingAsync(email, async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			var outcome = await scope.ServiceProvider.GetRequiredService<IPasswordResetService>()
				.ResetAsync(new ResetPasswordArgs(email, "reset-token-3", PasswordLoginRaceSpec._NewPassword));
			outcome.Should().BeOfType<PasswordResetOutcome.Success>();
		});

		await this._AssertRefusedAndNoSessionAsync(response, userId);
		// The upgrade of the old hash never overwrote the reset's password.
		await this._AssertPasswordIsAsync(userId, PasswordLoginRaceSpec._NewPassword);
	}

	[Fact]
	public async Task ItShouldLetTwoSimultaneousCorrectLoginsBothOpenASession() {
		var (email, userId) = await this._SeedAsync(PasswordUtils.HashPassword(TestConstants.SeedPassword));

		var responses = await Task.WhenAll(
			PasswordLoginRaceSpec._LoginAsync(this._Fixture.HttpClient, email),
			PasswordLoginRaceSpec._LoginAsync(this._Fixture.HttpClient, email)
		);

		responses.Should().OnlyContain(r => r.StatusCode == HttpStatusCode.OK);
		await using var check = this._Fixture.OpenDb();
		(await check.Context.Session.CountAsync(s => s.UserId == userId)).Should().Be(2);
		(await check.Context.User.SingleAsync(u => u.Id == userId)).LastSignInAt.Should().NotBeNull();
	}

	[Fact]
	public async Task ItShouldUpgradeAnOldHashAndOpenTheSessionWhenNothingRaces() {
		var (email, userId) = await this._SeedAsync(LegacyPasswordHash.Create(TestConstants.SeedPassword));

		var response = await PasswordLoginRaceSpec._LoginAsync(this._Fixture.HttpClient, email);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(TestConstants.SeedPassword, user.Password).NeedsRehash.Should().BeFalse();
		user.LastSignInAt.Should().NotBeNull();
		(await check.Context.Session.CountAsync(s => s.UserId == userId)).Should().Be(1);
	}

	// Holds the login at the entry of the session creation (the password is already
	// verified), runs the competing change to completion, then lets the login go on.
	private async Task<HttpResponseMessage> _LoginRacingAsync(string email, Func<Task> competingChange) {
		var gate = new SessionCreationGate();
		using var factory = this._Fixture.Factory.WithWebHostBuilder(builder => {
			builder.ConfigureServices(services => {
				services.RemoveAll<ISessionService>();
				services.AddScoped<SessionService>();
				services.AddScoped<ISessionService>(sp => new GatedSessionService(sp.GetRequiredService<SessionService>(), gate));
			});
		});
		using var client = factory.CreateClient();

		var login = PasswordLoginRaceSpec._LoginAsync(client, email);
		await gate.Reached.WaitAsync(TimeSpan.FromSeconds(30));
		await competingChange();
		gate.Release.SetResult();
		return await login;
	}

	private static async Task<HttpResponseMessage> _LoginAsync(HttpClient client, string email) {
		return await client.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password = TestConstants.SeedPassword }
		);
	}

	private async Task _AssertRefusedAndNoSessionAsync(HttpResponseMessage response, Guid userId) {
		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		(await response.Content.ReadAsStringAsync()).Should().Contain(ResponseKeys.InvalidEmailOrPassword);
		await using var check = this._Fixture.OpenDb();
		(await check.Context.Session.AnyAsync(s => s.UserId == userId)).Should().BeFalse();
	}

	private async Task _AssertPasswordIsAsync(Guid userId, string password) {
		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(password, user.Password).Matches.Should().BeTrue();
	}

	private async Task<(string Email, Guid UserId)> _SeedAsync(string passwordHash, string? resetToken = null) {
		await using var handle = this._Fixture.OpenDb();
		var user = new User {
			Email = $"login-race-{Guid.NewGuid():N}@example.com",
			Password = passwordHash,
			FirstName = "Login",
			LastName = "Race",
			Status = UserStatus.Active,
			IsVerified = true,
			PasswordResetToken = resetToken,
			PasswordResetTokenExpiresAt = resetToken is null ? null : DateTime.UtcNow.AddDays(1),
		};
		_ = handle.Context.User.Add(user);
		_ = await handle.Context.SaveChangesAsync();
		return (user.Email, user.GetRequiredId());
	}

	private async Task<Guid> _SeedSessionAsync(Guid userId) {
		await using var handle = this._Fixture.OpenDb();
		var session = new Session {
			UserId = userId,
			Token = $"current-{Guid.NewGuid():N}",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
		};
		_ = handle.Context.Session.Add(session);
		_ = await handle.Context.SaveChangesAsync();
		return session.Id ?? Guid.Empty;
	}

	private sealed class SessionCreationGate {
		public TaskCompletionSource ReachedSource { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
		public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
		public Task Reached {
			get {
				return this.ReachedSource.Task;
			}
		}
	}

	// Delegates everything; only the password sign-in waits at its entry.
	private sealed class GatedSessionService : ISessionService {
		private readonly ISessionService _Inner;
		private readonly SessionCreationGate _Gate;

		public GatedSessionService(ISessionService inner, SessionCreationGate gate) {
			this._Inner = inner;
			this._Gate = gate;
		}

		public async Task<Session?> CreateSessionForVerifiedPasswordAsync(
			VerifiedPasswordSessionArgs args,
			CancellationToken cancellationToken = default
		) {
			this._Gate.ReachedSource.TrySetResult();
			await this._Gate.Release.Task.WaitAsync(cancellationToken);
			return await this._Inner.CreateSessionForVerifiedPasswordAsync(args, cancellationToken);
		}

		public Task<Session> CreateSessionForUser(User user, CancellationToken cancellationToken = default) {
			return this._Inner.CreateSessionForUser(user, cancellationToken);
		}

		public Task<SessionData?> GetSessionByToken(string token, CancellationToken cancellationToken = default) {
			return this._Inner.GetSessionByToken(token, cancellationToken);
		}

		public Task<bool> RevokeRegularSessionForTokenAsync(string token, CancellationToken cancellationToken = default) {
			return this._Inner.RevokeRegularSessionForTokenAsync(token, cancellationToken);
		}
	}
}
