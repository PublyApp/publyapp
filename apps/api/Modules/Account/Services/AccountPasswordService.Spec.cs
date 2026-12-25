using System.Data.Common;

using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Users.Entities;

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

		var connectionString = await SpecDbHelper.GetConnectionStringFromScopeAsync(this._Fixture);
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql(connectionString)
			.AddInterceptors(new FailSessionDeleteInterceptor())
			.Options;
		await using (var failing = new AppDbContext(options)) {
			var service = new AccountPasswordService(failing, new NoopEnqueuer(), new HttpContextAccessor());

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

	[Fact]
	public async Task ItShouldKeepThePasswordAndEverySessionWhenTheAuditEntryFails() {
		// The audit entry is the last write inside the change transaction: a real
		// failing INSERT must roll the password swap and the revocation back.
		var (userId, currentSessionId, otherToken) =
			await this._SeedUserWithTwoSessionsAsync();
		string hashBefore;
		await using (var read = this._Fixture.OpenDb()) {
			hashBefore = (await read.Context.User.SingleAsync(u => u.Id == userId)).Password;
		}

		var connectionString =
			await SpecDbHelper.GetConnectionStringFromScopeAsync(this._Fixture);
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql(connectionString)
			.AddInterceptors(new FailAuditInsertInterceptor())
			.Options;
		await using (var failing = new AppDbContext(options)) {
			var service = new AccountPasswordService(failing, new NoopEnqueuer(), new HttpContextAccessor());

			var act = async () => await service.ChangeOwnPasswordAsync(
				new ChangeOwnPasswordArgs(
					userId,
					currentSessionId,
					TestConstants.SeedPassword,
					"Brand-New-Passw0rd!"
				)
			);

			var failure = await Assert.ThrowsAnyAsync<DbUpdateException>(act);
			failure.InnerException.Should()
				.BeOfType<InvalidOperationException>()
				.Which.Message.Should().Be("audit entry failed");
		}

		await using var check = this._Fixture.OpenDb();
		var user = await check.Context.User.SingleAsync(u => u.Id == userId);
		user.Password.Should().Be(hashBefore);
		(await check.Context.Session.AnyAsync(s => s.Token == otherToken)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldKeepThePasswordWhenThePasswordChangedNoticeCannotBeQueued() {
		var (userId, currentSessionId, otherToken) = await this._SeedUserWithTwoSessionsAsync();
		string hashBefore;
		await using (var read = this._Fixture.OpenDb()) {
			hashBefore = (await read.Context.User.SingleAsync(u => u.Id == userId)).Password;
		}

		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			var service = new AccountPasswordService(db, new ThrowingEnqueuer(), new HttpContextAccessor());
			var act = async () => await service.ChangeOwnPasswordAsync(new ChangeOwnPasswordArgs(
				userId,
				currentSessionId,
				TestConstants.SeedPassword,
				"Brand-New-Passw0rd!"
			));
			await act.Should().ThrowAsync<InvalidOperationException>();
		}

		await using var check = this._Fixture.OpenDb();
		(await check.Context.User.SingleAsync(u => u.Id == userId)).Password.Should().Be(hashBefore);
		(await check.Context.Session.AnyAsync(s => s.Token == otherToken)).Should().BeTrue();
		(await AccountPasswordServiceSpec._NoticeCountAsync(check.Context, userId)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldQueueExactlyOnePasswordChangedNoticeWhenThePasswordChanges() {
		var (userId, currentSessionId, _) = await this._SeedUserWithTwoSessionsAsync();

		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var service = scope.ServiceProvider.GetRequiredService<IAccountPasswordService>();
			(await service.ChangeOwnPasswordAsync(new ChangeOwnPasswordArgs(
				userId,
				currentSessionId,
				TestConstants.SeedPassword,
				"Brand-New-Passw0rd!"
			))).Should().BeOfType<ChangeOwnPasswordResult.Success>();
		}

		await using var check = this._Fixture.OpenDb();
		(await AccountPasswordServiceSpec._NoticeCountAsync(check.Context, userId)).Should().Be(1);
		var jobs = await check.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == "email.password-changed-notification.v1")
			.ToListAsync();
		jobs.Single(j => j.Payload.Contains(userId.ToString(), StringComparison.Ordinal))
			.Payload.Should().NotContain("@").And.NotContain("Passw0rd");
	}

	[Fact]
	public async Task ItShouldQueueNoNoticeWhenTheCurrentPasswordIsWrong() {
		var (userId, currentSessionId, _) = await this._SeedUserWithTwoSessionsAsync();

		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var service = scope.ServiceProvider.GetRequiredService<IAccountPasswordService>();
			(await service.ChangeOwnPasswordAsync(new ChangeOwnPasswordArgs(
				userId,
				currentSessionId,
				"not-the-current-password",
				"Brand-New-Passw0rd!"
			))).Should().BeOfType<ChangeOwnPasswordResult.CurrentPasswordIncorrect>();
		}

		await using var check = this._Fixture.OpenDb();
		(await AccountPasswordServiceSpec._NoticeCountAsync(check.Context, userId)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldStampUpdatedAtWhenThePasswordIsChanged() {
		var (userId, currentSessionId, _) = await this._SeedUserWithTwoSessionsAsync();
		await using (var backdate = this._Fixture.OpenDb()) {
			_ = await backdate.Context.Database.ExecuteSqlAsync(
				$"UPDATE users SET updated_at = now() - interval '1 day' WHERE id = {userId}");
		}
		var before = DateTime.UtcNow.AddHours(-1);

		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var service = scope.ServiceProvider.GetRequiredService<IAccountPasswordService>();
			(await service.ChangeOwnPasswordAsync(new ChangeOwnPasswordArgs(
				userId,
				currentSessionId,
				TestConstants.SeedPassword,
				"Brand-New-Passw0rd!"
			))).Should().BeOfType<ChangeOwnPasswordResult.Success>();
		}

		await using var check = this._Fixture.OpenDb();
		(await check.Context.User.SingleAsync(u => u.Id == userId)).UpdatedAt.Should().BeAfter(before);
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

	private static async Task<int> _NoticeCountAsync(AppDbContext db, Guid userId) {
		var jobs = await db.JobQueue.AsNoTracking()
			.Where(j => j.JobType == "email.password-changed-notification.v1")
			.ToListAsync();
		return jobs.Count(j => j.Payload.Contains(userId.ToString(), StringComparison.Ordinal));
	}

	// The failing-context tests fail on their own writes; the notice itself is not under test.
	private sealed class NoopEnqueuer : IJobEnqueuer {
		public Task<Guid> EnqueueAsync<TPayload>(
			JobDefinition<TPayload> definition,
			TPayload payload,
			EnqueueOptions? options = null,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(Guid.NewGuid());
		}
	}

	private sealed class ThrowingEnqueuer : IJobEnqueuer {
		public Task<Guid> EnqueueAsync<TPayload>(
			JobDefinition<TPayload> definition,
			TPayload payload,
			EnqueueOptions? options = null,
			CancellationToken cancellationToken = default
		) {
			throw new InvalidOperationException("enqueue failed");
		}
	}

	// Fails the session revocation only, after the password swap already ran in the
	// same transaction: the swap must be rolled back with it.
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

	// Fails the audit INSERT only, after every other write of the change transaction ran.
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
