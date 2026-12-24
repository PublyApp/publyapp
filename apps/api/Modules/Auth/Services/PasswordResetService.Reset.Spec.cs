using System.Data.Common;

using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Services;

// The reset commits the new hash, the token consumption and the session revocation
// together (#2851), and a token submitted twice is consumed once.
public sealed class PasswordResetServiceResetSpec : IClassFixture<ApiFixture> {
	private const string _NewPassword = "Correct horse battery 42";

	private readonly ApiFixture _Fixture;

	public PasswordResetServiceResetSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldKeepTheOldPasswordTheTokenAndEverySessionWhenTheRevocationFails() {
		var (email, token, userId, sessionToken) = await this._SeedAsync();

		var connectionString = await SpecDbHelper.GetConnectionStringFromScopeAsync(this._Fixture);
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql(connectionString)
			.AddInterceptors(new FailSessionDeleteInterceptor())
			.Options;
		await using (var failing = new AppDbContext(options)) {
			var service = new PasswordResetService(
				failing,
				new JobEnqueuer(failing, new RequestAuthContext()),
				new HttpContextAccessor()
			);

			var act = async () => await service.ResetAsync(new ResetPasswordArgs(email, token, PasswordResetServiceResetSpec._NewPassword));

			_ = await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("revocation failed");
		}

		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(TestConstants.SeedPassword, user.Password).Matches.Should().BeTrue();
		user.PasswordResetToken.Should().Be(token);
		(await check.Context.Session.AnyAsync(s => s.Token == sessionToken)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldChangeThePasswordConsumeTheTokenAndRevokeEverySessionOnSuccess() {
		var (email, token, userId, sessionToken) = await this._SeedAsync();
		await using (var backdate = this._Fixture.OpenDb()) {
			_ = await backdate.Context.Database.ExecuteSqlAsync(
				$"UPDATE users SET updated_at = now() - interval '1 day' WHERE id = {userId}");
		}
		var before = DateTime.UtcNow.AddHours(-1);

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var service = scope.ServiceProvider.GetRequiredService<IPasswordResetService>();
		var outcome = await service.ResetAsync(new ResetPasswordArgs(email, token, PasswordResetServiceResetSpec._NewPassword));

		outcome.Should().BeOfType<PasswordResetOutcome.Success>();
		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(PasswordResetServiceResetSpec._NewPassword, user.Password).Matches.Should().BeTrue();
		user.PasswordResetToken.Should().BeNull();
		user.PasswordResetTokenExpiresAt.Should().BeNull();
		user.UpdatedAt.Should().BeAfter(before);
		(await check.Context.Session.AnyAsync(s => s.Token == sessionToken)).Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldRefuseAnExpiredTokenAndChangeNothing() {
		var (email, token, userId, sessionToken) = await this._SeedAsync(DateTime.UtcNow.AddMinutes(-1));

		(await this._ResetAsync(new ResetPasswordArgs(email, token, PasswordResetServiceResetSpec._NewPassword)))
			.Should().BeOfType<PasswordResetOutcome.InvalidToken>();

		await this._AssertUntouchedAsync(userId, token, sessionToken);
	}

	[Fact]
	public async Task ItShouldRefuseATokenSubmittedWithAnotherUsersEmailAndChangeNothing() {
		var (_, token, userId, sessionToken) = await this._SeedAsync();
		var (otherEmail, _, _, _) = await this._SeedAsync();

		(await this._ResetAsync(new ResetPasswordArgs(otherEmail, token, PasswordResetServiceResetSpec._NewPassword)))
			.Should().BeOfType<PasswordResetOutcome.InvalidToken>();

		await this._AssertUntouchedAsync(userId, token, sessionToken);
	}

	[Fact]
	public async Task ItShouldKeepThePasswordAndTheTokenWhenTheAuditEntryFails() {
		// The audit entry is the last write inside the reset transaction: a real
		// failing INSERT must roll the hash swap, the token consumption and the
		// revocation back, so an error answer never hides a changed password.
		var (email, token, userId, sessionToken) = await this._SeedAsync();

		var connectionString =
			await SpecDbHelper.GetConnectionStringFromScopeAsync(this._Fixture);
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql(connectionString)
			.AddInterceptors(new FailAuditInsertInterceptor())
			.Options;
		await using (var failing = new AppDbContext(options)) {
			var service = new PasswordResetService(
				failing,
				new JobEnqueuer(failing, new RequestAuthContext()),
				new HttpContextAccessor()
			);

			var act = async () => await service.ResetAsync(
				new ResetPasswordArgs(
					email, token, PasswordResetServiceResetSpec._NewPassword
				)
			);

			var failure = await Assert.ThrowsAnyAsync<DbUpdateException>(act);
			failure.InnerException.Should()
				.BeOfType<InvalidOperationException>()
				.Which.Message.Should().Be("audit entry failed");
		}

		await this._AssertUntouchedAsync(userId, token, sessionToken);

		// The token was not consumed: a fresh service completes the reset with it.
		(await this._ResetAsync(
			new ResetPasswordArgs(email, token, PasswordResetServiceResetSpec._NewPassword)
		)).Should().BeOfType<PasswordResetOutcome.Success>();

		await using var after = this._Fixture.OpenDb();
		var resetUser = await after.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(
			PasswordResetServiceResetSpec._NewPassword,
			resetUser.Password
		).Matches.Should().BeTrue();
		resetUser.PasswordResetToken.Should().BeNull();
	}

	private async Task<PasswordResetOutcome> _ResetAsync(ResetPasswordArgs args) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await scope.ServiceProvider.GetRequiredService<IPasswordResetService>().ResetAsync(args);
	}

	private async Task _AssertUntouchedAsync(Guid userId, string token, string sessionToken) {
		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		PasswordUtils.VerifyPassword(TestConstants.SeedPassword, user.Password).Matches.Should().BeTrue();
		user.PasswordResetToken.Should().Be(token);
		(await check.Context.Session.AnyAsync(s => s.Token == sessionToken)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldLetOnlyOneOfTwoConcurrentSubmissionsOfTheSameTokenWin() {
		var (email, token, _, _) = await this._SeedAsync();

		async Task<PasswordResetOutcome> SubmitAsync() {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await scope.ServiceProvider
				.GetRequiredService<IPasswordResetService>()
				.ResetAsync(new ResetPasswordArgs(email, token, PasswordResetServiceResetSpec._NewPassword));
		}

		var outcomes = await Task.WhenAll(SubmitAsync(), SubmitAsync());

		outcomes.OfType<PasswordResetOutcome.Success>().Should().HaveCount(1);
		outcomes.OfType<PasswordResetOutcome.InvalidToken>().Should().HaveCount(1);
	}

	private async Task<(string Email, string Token, Guid UserId, string SessionToken)> _SeedAsync(DateTime? expiresAt = null) {
		await using var handle = this._Fixture.OpenDb();
		var db = handle.Context;
		var token = $"reset-{Guid.NewGuid():N}";
		var user = new User {
			Email = $"reset-atomic-{Guid.NewGuid():N}@example.com",
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = "Atomic",
			LastName = "Reset",
			Status = UserStatus.Active,
			IsVerified = true,
			PasswordResetToken = token,
			PasswordResetTokenExpiresAt = expiresAt ?? DateTime.UtcNow.AddHours(1),
		};
		_ = db.User.Add(user);
		await db.SaveChangesAsync();
		var session = new Session {
			UserId = user.GetRequiredId(),
			Token = $"session-{Guid.NewGuid():N}",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
		};
		_ = db.Session.Add(session);
		await db.SaveChangesAsync();
		return (user.Email, token, user.GetRequiredId(), session.Token);
	}

	// Fails the revocation only, after the hash swap already ran in the same transaction.
	private sealed class FailSessionDeleteInterceptor : DbCommandInterceptor {
		public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<int> result,
			CancellationToken cancellationToken = default
		) {
			if (command.CommandText.Contains("DELETE FROM sessions", StringComparison.Ordinal)) {
				throw new InvalidOperationException("revocation failed");
			}
			return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
		}
	}

	// Fails the audit INSERT only, after every other write of the reset transaction ran.
	private sealed class FailAuditInsertInterceptor : DbCommandInterceptor {
		public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<int> result,
			CancellationToken cancellationToken = default
		) {
			FailAuditInsertInterceptor._FailOnAuditInsert(command);
			return base.NonQueryExecutingAsync(command, eventData, result, cancellationToken);
		}

		public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<DbDataReader> result,
			CancellationToken cancellationToken = default
		) {
			FailAuditInsertInterceptor._FailOnAuditInsert(command);
			return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
		}

		private static void _FailOnAuditInsert(DbCommand command) {
			if (command.CommandText.Contains(
				"INSERT INTO audit_logs", StringComparison.Ordinal
			)) {
				throw new InvalidOperationException("audit entry failed");
			}
		}
	}
}
