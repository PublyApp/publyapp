using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Jobs;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Services;

public sealed class CreateStaffUserServiceSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public CreateStaffUserServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task ItShouldRejectWhenUserHasTenantOrProjectAccounts() {
		var email = $"create-staff-f1-{Guid.NewGuid():N}@example.com";

		await using var db = this._Fixture.OpenDb();
		await CreateStaffUserServiceSpec._SeedUserWithTenantAccountAsync(db.Context, email);

		var enqueuer = new RejectingEnqueuer();
		var service = new CreateStaffUserService(
			db.Context,
			enqueuer
		);

		var result = await service.CreateStaffUserAsync(
			new CreateStaffUserArgs(
				Email: email,
				LastName: "Staff",
				FirstName: "Atomic",
				AvatarUrl: null,
				Password: PasswordUtils.HashPassword("unused-password"),
				SendNotification: true
			),
			CancellationToken.None
		);

		result.Should().BeOfType<CreateStaffUserServiceResult.UserHasTenantOrProjectAccounts>();
		enqueuer.Calls.Should().Be(0);

		await using var verify = this._CreateDbContext();
		(await verify.User.AnyAsync(u => u.Email == email)).Should().BeTrue(
			"account conflicts must not create an additional user row"
		);
		(await verify.User.CountAsync(u => u.Email == email)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldRollbackUserAndAccountWhenEnqueueFails() {
		var email = $"create-staff-rollback-{Guid.NewGuid():N}@example.com";

		await using var db = this._Fixture.OpenDb();
		var service = new CreateStaffUserService(
			db.Context,
			new RejectingEnqueuer()
		);

		var act = async () => await service.CreateStaffUserAsync(
			new CreateStaffUserArgs(
				Email: email,
				LastName: "Staff",
				FirstName: "Atomic",
				AvatarUrl: null,
				Password: PasswordUtils.HashPassword("unused-password"),
				SendNotification: true
			),
			CancellationToken.None
		);

		await act.Should().ThrowAsync<InvalidOperationException>();

		await using var verify = this._CreateDbContext();
		(await verify.User.CountAsync(u => u.Email == email)).Should().Be(0);
		(await verify.UserAccount.CountAsync(a => a.User.Email == email)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldCreateUserAccountAndEnqueueVerifyEmailWhenSuccessful() {
		var email = $"create-staff-success-{Guid.NewGuid():N}@example.com";

		await using var db = this._Fixture.OpenDb();

		var enqueuer = new RecordingEnqueuer();
		var service = new CreateStaffUserService(
			db.Context,
			enqueuer
		);

		var result = await service.CreateStaffUserAsync(
			new CreateStaffUserArgs(
				Email: email,
				LastName: "Staff",
				FirstName: "Atomic",
				AvatarUrl: null,
				Password: PasswordUtils.HashPassword("unused-password"),
				SendNotification: true
			),
			CancellationToken.None
		);

		var success = result.Should().BeOfType<CreateStaffUserServiceResult.Success>().Subject;
		success.IsNewUser.Should().BeTrue();
		enqueuer.Calls.Should().Be(1);
		enqueuer.Payload.Should().BeOfType<VerifyEmailPayload>();
		enqueuer.Payload.Should().BeEquivalentTo(new VerifyEmailPayload {
			UserId = success.User.GetRequiredId(),
			IsWelcomeEmail = true
		});

		await using var verify = this._CreateDbContext();
		var persistedUser = await verify.User
			.AsNoTracking()
			.FirstAsync(u => u.Email == email);
		persistedUser.GetRequiredId().Should().Be(success.User.GetRequiredId());

		var persistedAccount = await verify.UserAccount
			.AsNoTracking()
			.SingleAsync(a => a.UserId == persistedUser.GetRequiredId());
		persistedAccount.Scope.Should().Be(AccountScope.Staff);
	}

	[Fact]
	public async Task ItShouldQueueExactlyOneJoinedNoticeWhenAnExistingUserBecomesStaff() {
		var email = $"create-staff-joined-{Guid.NewGuid():N}@example.com";
		var userId = await this._SeedPlainUserAsync(email);

		var result = await this._CreateAsync(email, sendNotification: true);

		result.Should().BeOfType<CreateStaffUserServiceResult.Success>()
			.Which.IsNewUser.Should().BeFalse();
		var notices = await this._JoinedNoticesAsync(userId);
		notices.Should().ContainSingle().Which.Payload.Should().NotContain("@");
	}

	[Fact]
	public async Task ItShouldNotMakeAnExistingUserStaffWhenTheJoinedNoticeCannotBeQueued() {
		var email = $"create-staff-joined-rollback-{Guid.NewGuid():N}@example.com";
		var userId = await this._SeedPlainUserAsync(email);

		await using var db = this._Fixture.OpenDb();
		var service = new CreateStaffUserService(db.Context, new RejectingEnqueuer());
		var act = async () => await service.CreateStaffUserAsync(
			new CreateStaffUserArgs(
				Email: email,
				LastName: "Staff",
				FirstName: "Joined",
				AvatarUrl: null,
				Password: PasswordUtils.HashPassword("unused-password"),
				SendNotification: true
			),
			CancellationToken.None
		);
		await act.Should().ThrowAsync<InvalidOperationException>();

		await using var verify = this._CreateDbContext();
		(await verify.UserAccount.CountAsync(a => a.UserId == userId)).Should().Be(0);
		(await this._JoinedNoticesAsync(userId)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldQueueNoJoinedNoticeWhenNotificationIsOff() {
		var email = $"create-staff-quiet-{Guid.NewGuid():N}@example.com";
		var userId = await this._SeedPlainUserAsync(email);

		_ = await this._CreateAsync(email, sendNotification: false);

		(await this._JoinedNoticesAsync(userId)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldQueueNoJoinedNoticeWhenTheUserIsAlreadyStaff() {
		var email = $"create-staff-twice-{Guid.NewGuid():N}@example.com";
		var userId = await this._SeedPlainUserAsync(email);
		_ = await this._CreateAsync(email, sendNotification: true);

		var second = await this._CreateAsync(email, sendNotification: true);

		second.Should().BeOfType<CreateStaffUserServiceResult.UserAlreadyStaffUser>();
		(await this._JoinedNoticesAsync(userId)).Should().HaveCount(1);
	}

	[Fact]
	public async Task ItShouldQueueNoJoinedNoticeForANewUser() {
		var email = $"create-staff-new-{Guid.NewGuid():N}@example.com";

		var result = await this._CreateAsync(email, sendNotification: true);

		var success = result.Should().BeOfType<CreateStaffUserServiceResult.Success>().Subject;
		(await this._JoinedNoticesAsync(success.User.GetRequiredId())).Should().BeEmpty();
	}

	private async Task<CreateStaffUserServiceResult> _CreateAsync(string email, bool sendNotification) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var service = scope.ServiceProvider.GetRequiredService<ICreateStaffUserService>();
		return await service.CreateStaffUserAsync(
			new CreateStaffUserArgs(
				Email: email,
				LastName: "Staff",
				FirstName: "Joined",
				AvatarUrl: null,
				Password: PasswordUtils.HashPassword("unused-password"),
				SendNotification: sendNotification
			),
			CancellationToken.None
		);
	}

	private async Task<Guid> _SeedPlainUserAsync(string email) {
		await using var db = this._CreateDbContext();
		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword("unused-password"),
			FirstName = "Seed",
			LastName = "User",
			Status = UserStatus.Active,
			IsVerified = true
		};
		_ = db.User.Add(user);
		_ = await db.SaveChangesAsync();
		return user.GetRequiredId();
	}

	private async Task<List<JobQueueItem>> _JoinedNoticesAsync(Guid userId) {
		await using var db = this._CreateDbContext();
		var jobs = await db.JobQueue.AsNoTracking()
			.Where(j => j.JobType == "email.staff-joined-notification.v1")
			.ToListAsync();
		return jobs.Where(j => j.Payload.Contains(userId.ToString(), StringComparison.Ordinal)).ToList();
	}

	private static async Task _SeedUserWithTenantAccountAsync(
		AppDbContext dbContext,
		string email
	) {
		var tenant = new Tenant {
			Code = $"tenant-{Guid.NewGuid():N}",
			Name = "Tenant",
			Status = TenantStatus.Active,
			MaxUsers = 100
		};
		dbContext.Tenant.Add(tenant);
		await dbContext.SaveChangesAsync();

		var user = new User {
			Email = email,
			Password = PasswordUtils.HashPassword("unused-password"),
			FirstName = "Seed",
			LastName = "User",
			Status = UserStatus.Active,
			IsVerified = true
		};
		dbContext.User.Add(user);
		await dbContext.SaveChangesAsync();

		var account = UserAccount.CreateTenantAccount(
			user.GetRequiredId(),
			tenant.GetRequiredId()
		);
		await dbContext.UserAccount.AddAsync(account);
		await dbContext.SaveChangesAsync();
	}


	private AppDbContext _CreateDbContext() {
		return this._CreateDbContext(applicationName: null);
	}

	private AppDbContext _CreateDbContext(string? applicationName) {
		var connectionString = SpecDbHelper.GetBaseConnectionString(this._Fixture);
		if (applicationName is not null) {
			var builder = new NpgsqlConnectionStringBuilder(connectionString) {
				ApplicationName = applicationName
			};
			connectionString = builder.ConnectionString;
		}

		return new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(connectionString)
				.Options
		);
	}

	private sealed class RecordingEnqueuer : IJobEnqueuer {
		public int Calls { get; private set; }
		public VerifyEmailPayload? Payload { get; private set; }

		public Task<Guid> EnqueueAsync<TPayload>(
			JobDefinition<TPayload> definition,
			TPayload payload,
			EnqueueOptions? options = null,
			CancellationToken cancellationToken = default
		) {
			this.Calls += 1;
			if (payload is VerifyEmailPayload verifyEmailPayload) {
				this.Payload = verifyEmailPayload;
			}

			return Task.FromResult(Guid.NewGuid());
		}
	}

	private sealed class RejectingEnqueuer : IJobEnqueuer {
		public int Calls { get; private set; }

		public Task<Guid> EnqueueAsync<TPayload>(
			JobDefinition<TPayload> definition,
			TPayload payload,
			EnqueueOptions? options = null,
			CancellationToken cancellationToken = default
		) {
			this.Calls += 1;
			throw new InvalidOperationException("not used in this test");
		}
	}

}
