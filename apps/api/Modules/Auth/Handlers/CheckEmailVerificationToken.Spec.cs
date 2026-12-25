using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

public sealed class CheckEmailVerificationTokenSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;

	public CheckEmailVerificationTokenSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
	}

	[Fact]
	public async Task
	ItShouldReturnExpiredTranslationKeyWhenEmailVerificationTokenExpired() {
		var user = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(-1));

		using var response = await this._CheckAsync(user.Email, user.Token);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("email-verification-token-expired");
	}

	[Fact]
	public async Task
	ItShouldReturnGenericInvalidTranslationKeyWhenEmailVerificationIdCannotBeDecrypted() {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var services = scope.ServiceProvider;
		var result = await CheckEmailVerificationToken.Handle(
			new CheckEmailVerificationTokenQuery {
				Id = "not-valid-encrypted-data",
				Token = $"unused-{Guid.NewGuid():N}"
			},
			services.GetRequiredService<IUserService>(),
			services.GetRequiredService<IEmailVerifiedService>(),
			CancellationToken.None
		);

		var problem = await CheckEmailVerificationTokenSpec._ExecuteProblemAsync(result);

		problem.TranslationKey.Should().Be("invalid-email-verification-token");
	}

	[Fact]
	public async Task
	ItShouldReturnGenericInvalidTranslationKeyWhenEmailVerificationTokenNotFound() {
		using var response = await this._CheckAsync(
			$"unknown-{Guid.NewGuid():N}@example.com",
			$"missing-{Guid.NewGuid():N}"
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("invalid-email-verification-token");
	}

	[Fact]
	public async Task
	ItShouldReturnGenericInvalidTranslationKeyWhenEmailVerificationEmailMismatched() {
		var user = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(5));

		using var response = await this._CheckAsync(
			$"mismatch-{Guid.NewGuid():N}@example.com",
			user.Token
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("invalid-email-verification-token");
	}

	[Fact]
	public async Task
	ItShouldReturnOkWithExpectedResultWhenEmailVerificationTokenValid() {
		var user = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(5));

		using var response = await this._CheckAsync(user.Email, user.Token);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<CheckEmailVerificationTokenResult>();
		result.Should().NotBeNull();
		Assert.NotNull(result);
		result.Status.Should().Be("success");
		result.ResetPasswordUrl.Should().NotBeNullOrWhiteSpace();
	}

	[Fact]
	public async Task
	ItShouldQueueExactlyOneVerifiedNoticeWhenTheEmailIsVerified() {
		var user = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(5));

		using var response = await this._CheckAsync(user.Email, user.Token);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var notices = await this._NoticesAsync(user.Email);
		notices.Should().ContainSingle().Which.Payload.Should().NotContain("@");
	}

	[Fact]
	public async Task
	ItShouldQueueNoVerifiedNoticeWhenTheTokenIsExpiredOrWrong() {
		var expired = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(-1));
		var valid = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(5));

		using var expiredResponse = await this._CheckAsync(expired.Email, expired.Token);
		using var mismatchResponse = await this._CheckAsync(
			$"mismatch-{Guid.NewGuid():N}@example.com",
			valid.Token
		);

		expiredResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		mismatchResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		(await this._NoticesAsync(expired.Email)).Should().BeEmpty();
		(await this._NoticesAsync(valid.Email)).Should().BeEmpty();
	}

	[Fact]
	public async Task
	ItShouldKeepTheUserUnverifiedWhenTheVerifiedNoticeCannotBeQueued() {
		var seeded = await this._CreateUserAsync(DateTime.UtcNow.AddMinutes(5));

		await using (var scope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			var user = await db.User.SingleAsync(u => u.Email == seeded.Email);
			user.IsVerified = true;
			user.EmailVerifyToken = null;
			var service = new EmailVerifiedService(db, new ThrowingEnqueuer());
			var act = async () => await service.SaveVerifiedAsync(user);
			await act.Should().ThrowAsync<InvalidOperationException>();
		}

		await using var verify = this._Fixture.OpenDb();
		var persisted = await verify.Context.User.AsNoTracking().SingleAsync(u => u.Email == seeded.Email);
		persisted.IsVerified.Should().BeFalse();
		persisted.EmailVerifyToken.Should().Be(seeded.Token);
		(await this._NoticesAsync(seeded.Email)).Should().BeEmpty();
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

	private async Task<List<JobQueueItem>> _NoticesAsync(string email) {
		await using var db = this._Fixture.OpenDb();
		var userId = (await db.Context.User.AsNoTracking().SingleAsync(u => u.Email == email)).GetRequiredId();
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == "email.email-verified-notification.v1")
			.ToListAsync();
		return jobs.Where(j => j.Payload.Contains(userId.ToString(), StringComparison.Ordinal)).ToList();
	}

	private async Task<HttpResponseMessage> _CheckAsync(string email, string token) {
		var id = Uri.EscapeDataString(CryptoUtils.EncryptString(email));
		return await this._Http.GetAsync(
			$"{Routes.Auth.CheckEmailVerificationToken}?id={id}&token={token}"
		);
	}

	private async Task<(string Email, string Token)> _CreateUserAsync(DateTime expiresAt) {
		var email = $"check-verification-{Guid.NewGuid():N}@example.com";
		var token = $"verify-{Guid.NewGuid():N}";

		await using var db = this._Fixture.OpenDb();
		_ = db.Context.User.Add(new User {
			Email = email,
			Password = PasswordUtils.HashPassword(TestConstants.SeedPassword),
			FirstName = "Verification",
			LastName = "Check",
			IsVerified = false,
			Status = UserStatus.Active,
			EmailVerifyToken = token,
			EmailVerifyTokenExpiresAt = expiresAt
		});
		_ = await db.Context.SaveChangesAsync();

		return (email, token);
	}

	private static async Task<AppProblemDetails> _ExecuteProblemAsync(IResult result) {
		var context = new DefaultHttpContext();
		context.Response.Body = new MemoryStream();

		await result.ExecuteAsync(context);

		context.Response.StatusCode.Should().Be(StatusCodes.Status400BadRequest);
		context.Response.Body.Position = 0;
		var problem = await JsonSerializer.DeserializeAsync<AppProblemDetails>(
			context.Response.Body,
			JsonSerializerOptions.Web
		);
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		return problem;
	}
}
