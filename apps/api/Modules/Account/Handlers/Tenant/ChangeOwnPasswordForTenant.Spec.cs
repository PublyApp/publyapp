using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Account.Audit;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Impersonations.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Account.Handlers.Tenant;

// Every spec seeds its own tenant and member, so changing a password never races
// the shared seeded accounts. The per-user rate bucket is shared across the spec
// class on purpose: no spec sends more than two requests for one user.
public sealed class ChangeOwnPasswordForTenantSpec : IClassFixture<ApiFixture> {
	private const string _NewPassword = "Brand-New-Passw0rd!";

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public ChangeOwnPasswordForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _GetUrl() {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Account.ForTenant.Root,
			Routes.Account.ForTenant.ChangePassword
		);
	}

	[Fact]
	public async Task ItShouldReplaceThePasswordSoOnlyTheNewOneSignsIn() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._GetPasswordHashAsync(userId)).Should().NotBe(before);
		_ = await this._AuthClient.LoginAsync(email, ChangeOwnPasswordForTenantSpec._NewPassword);
		(await this._LoginStatusAsync(email, TestConstants.SeedPassword))
			.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldSignOutTheOtherSessionsAndKeepTheCurrentOne() {
		var (tenantId, email, _) = await this._SeedMemberAsync();
		var current = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var otherA = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var otherB = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._ChangeAsync(
			current, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._SessionExistsAsync(current)).Should().BeTrue();
		(await this._SessionExistsAsync(otherA)).Should().BeFalse();
		(await this._SessionExistsAsync(otherB)).Should().BeFalse();
		using var stillSignedIn = await this._GetProfileAsync(current, tenantId);
		stillSignedIn.StatusCode.Should().Be(HttpStatusCode.OK);
		using var signedOut = await this._GetProfileAsync(otherA, tenantId);
		signedOut.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task ItShouldLeaveAnotherUsersSessionsAlone() {
		var (tenantId, email, _) = await this._SeedMemberAsync();
		var (_, otherEmail, _) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var bystander = await this._AuthClient.LoginAsync(otherEmail, TestConstants.SeedPassword);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._SessionExistsAsync(bystander)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldAuditTheChangeWithoutAnyPasswordInIt() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var audit = await AuditLogTestHelper.GetLatestForActionAsync(
			db, AccountAuditActions.Account.Password.Changed, startedAt, userId
		);
		audit.TargetId.Should().Be(userId);
		audit.Details.Should().NotContain(TestConstants.SeedPassword);
		audit.Details.Should().NotContain(ChangeOwnPasswordForTenantSpec._NewPassword);
		audit.Details.Should().NotContain(
			"PasswordResetLink",
			"a signed-in change is not a reset-link change"
		);
	}

	[Fact]
	public async Task ItShouldRefuseAWrongCurrentPasswordAndChangeNothing() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var other = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);

		using var response = await this._ChangeAsync(
			token, tenantId, "Not-The-Current-1!", ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldBeValidationProblemAsync(
			ResponseKeys.CurrentPasswordIncorrect
		);
		(await this._GetPasswordHashAsync(userId)).Should().Be(before);
		(await this._SessionExistsAsync(other)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldRefuseANewPasswordEqualToTheCurrentOne() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, TestConstants.SeedPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldBeValidationProblemAsync(
			ResponseKeys.NewPasswordSameAsCurrent
		);
		(await this._GetPasswordHashAsync(userId)).Should().Be(before);
	}

	[Fact]
	public async Task ItShouldRefuseAWeakNewPassword() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, "short"
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldHaveValidationErrorAsync("NewPassword");
		(await this._GetPasswordHashAsync(userId)).Should().Be(before);
	}

	[Fact]
	public async Task ItShouldRefuseAnImpersonationSessionAndChangeNothing() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var impersonation = await this._StartImpersonationAsync(tenantId);
		var ordinary = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);

		using var response = await this._ChangeAsync(
			impersonation, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(
			ResponseKeys.PasswordChangeImpersonationRefused
		);
		(await this._GetPasswordHashAsync(userId)).Should().Be(before);
		(await this._SessionExistsAsync(ordinary)).Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldRefuseAnAnonymousRequest() {
		var (tenantId, _, _) = await this._SeedMemberAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			ChangeOwnPasswordForTenantSpec._GetUrl()
		).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			currentPassword = TestConstants.SeedPassword,
			newPassword = ChangeOwnPasswordForTenantSpec._NewPassword,
		});
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task ItShouldSendThePasswordChangedNoticeInEnglishAndFrench() {
		var (tenantId, email, _) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._ChangeAsync(
			token, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var sent = await this._WaitForEmailAsync(email);
		sent.Should().NotBeNull();
		Assert.NotNull(sent);
		sent.Subject.Should().Contain("password was changed").And.Contain("mot de passe a été modifié");
		sent.HtmlBody.Should().NotContain(TestConstants.SeedPassword)
			.And.NotContain(ChangeOwnPasswordForTenantSpec._NewPassword);
	}

	[Fact]
	public async Task ItShouldKeepTheChangeWhenTheNoticeCannotBeSent() {
		var (tenantId, email, userId) = await this._SeedMemberAsync();
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var before = await this._GetPasswordHashAsync(userId);
		var adapter = this._Fixture.GetMemoryEmailAdapter();
		adapter.FailWith = request => request.To == email
			? new EmailProviderPermanentException("provider_rejected:spec")
			: null;

		try {
			using var response = await this._ChangeAsync(
				token, tenantId, TestConstants.SeedPassword, ChangeOwnPasswordForTenantSpec._NewPassword
			);

			response.StatusCode.Should().Be(HttpStatusCode.OK);
			(await this._GetPasswordHashAsync(userId)).Should().NotBe(before);
		} finally {
			adapter.FailWith = null;
		}
	}

	private async Task<EmailRequest?> _WaitForEmailAsync(string to) {
		var adapter = this._Fixture.GetMemoryEmailAdapter();
		for (var attempt = 0; attempt < 50; attempt++) {
			var sent = adapter.SentEmails.FirstOrDefault(e => e.To == to);
			if (sent is not null) {
				return sent;
			}
			await Task.Delay(100);
		}
		return null;
	}

	private async Task<HttpResponseMessage> _ChangeAsync(
		string token,
		Guid tenantId,
		string currentPassword,
		string newPassword
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			ChangeOwnPasswordForTenantSpec._GetUrl()
		).WithSessionToken(token).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new { currentPassword, newPassword });
		return await this._Http.SendAsync(request);
	}

	private async Task<HttpResponseMessage> _GetProfileAsync(string token, Guid tenantId) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			PathUtils.Join(
				Routes.Tenant.Root,
				Routes.Account.ForTenant.Root,
				Routes.Account.ForTenant.Profile
			)
		).WithSessionToken(token).WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	private async Task<HttpStatusCode> _LoginStatusAsync(string email, string password) {
		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password }
		);
		return response.StatusCode;
	}

	private async Task<(Guid TenantId, string Email, Guid UserId)> _SeedMemberAsync() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			"Password Change",
			code: $"pwd-{Guid.NewGuid():N}"
		);
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture, tenantId, [], emailPrefix: "pwd-change"
		);
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		var user = await db.User.SingleAsync(u => u.Email == email);
		var userId = user.GetRequiredId();
		return (tenantId, email, userId);
	}

	private async Task<string> _GetPasswordHashAsync(Guid userId) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return await db.User
			.Where(u => u.Id == userId)
			.Select(u => u.Password)
			.SingleAsync();
	}

	private async Task<bool> _SessionExistsAsync(string token) {
		await using var db = SpecDbHelper.CreateDbContext(this._Fixture);
		return await db.Session.AnyAsync(s => s.Token == token);
	}

	private async Task<string> _StartImpersonationAsync(Guid tenantId) {
		await using var staffDb = SpecDbHelper.CreateDbContext(this._Fixture);
		var staff = new User {
			Email = $"pwd-staff-{Guid.NewGuid():N}@example.com",
			Password = PasswordUtils.HashPassword("unused-password"),
			FirstName = "Staff",
			LastName = "Actor",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		staffDb.User.Add(staff);
		await staffDb.SaveChangesAsync();

		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var service = new ImpersonationService(
			scope.ServiceProvider.GetRequiredService<AppDbContext>(),
			new Microsoft.AspNetCore.Http.HttpContextAccessor(),
			NullLogger<ImpersonationService>.Instance
		);
		var session = await service.CreateImpersonationSessionAsync(
			new CreateImpersonationSessionArgs(tenantId, staff.GetRequiredId(), "password spec"),
			CancellationToken.None
		);
		return session.Token;
	}
}
