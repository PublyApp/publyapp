
using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Auth.Handlers;

public sealed class PasswordLoginSpec
	: IClassFixture<ApiFixture> {
	private readonly HttpClient _Http;

	private readonly ApiFixture _Fixture;

	public PasswordLoginSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
	}

	private async Task<List<AuditLog>> _SignInEventsAsync(
		string action,
		string? emailContains = null
	) {
		using var scope =
			this._Fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();

		var query =
			from auditLog in dbContext.AuditLog
				.AsNoTracking()
			where auditLog.Action == action
				&& (
					emailContains == null
					|| (
						auditLog.Details != null
						&& auditLog.Details.Contains(emailContains)
					)
				)
			orderby auditLog.CreatedAt descending
			select auditLog;

		return await query.ToListAsync();
	}

	[Fact]
	public async Task
	ItShouldReturnSessionTokenWithValidCredentials() {
		var loginRequest = new {
			email = TestConstants.StaffAdminEmail,
			password = TestConstants.SeedPassword
		};

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			loginRequest
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var result = await response.Content
			.ReadFromJsonAsync<LoginResponse>();
		result.Should().NotBeNull();
		Assert.NotNull(result);
		result.SessionToken.Should().NotBeNullOrEmpty();
		result.UserId.Should().NotBeEmpty();
	}

	private async Task _SetPasswordHashAsync(string email, string hash) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		_ = await dbContext.User
			.Where(u => u.Email == email)
			.ExecuteUpdateAsync(s => s.SetProperty(u => u.Password, hash));
	}

	private async Task<string> _GetPasswordHashAsync(string email) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		return await dbContext.User
			.AsNoTracking()
			.Where(u => u.Email == email)
			.Select(u => u.Password)
			.SingleAsync();
	}

	[Fact]
	public async Task
	ItShouldLeaveTheStoredHashUntouchedOnAWrongPassword() {
		var email = TestConstants.StaffAdminEmail;
		var legacyHash = LegacyPasswordHash.Create(TestConstants.SeedPassword);
		await this._SetPasswordHashAsync(email, legacyHash);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password = "wrong-password-at-least-6-chars" }
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		(await this._GetPasswordHashAsync(email)).Should().Be(legacyHash);
	}

	[Fact]
	public async Task
	ItShouldUpgradeALegacyHashOnSuccessfulLogin() {
		var email = TestConstants.StaffAdminEmail;
		var legacyHash = LegacyPasswordHash.Create(TestConstants.SeedPassword);

		using (var scope = this._Fixture.Factory.Services.CreateScope()) {
			var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			_ = await dbContext.User
				.Where(u => u.Email == email)
				.ExecuteUpdateAsync(s => s.SetProperty(u => u.Password, legacyHash));
		}

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password = TestConstants.SeedPassword }
		);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		string stored;
		using (var scope = this._Fixture.Factory.Services.CreateScope()) {
			var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			stored = await dbContext.User
				.AsNoTracking()
				.Where(u => u.Email == email)
				.Select(u => u.Password)
				.SingleAsync();
		}

		stored.Should().StartWith("v2.");
		stored.Should().NotBe(legacyHash);

		// Nobody is locked out: the same password still works on the new hash.
		using var again = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password = TestConstants.SeedPassword }
		);
		again.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnSessionTokenWithMixedCaseEmail() {
		var mixedCaseEmail = TestConstants.StaffAdminEmail
			.Replace("staff", "StAfF", StringComparison.Ordinal)
			.Replace("admin", "AdMiN", StringComparison.Ordinal)
			.Replace("example", "ExAmPlE", StringComparison.Ordinal);

		var loginRequest = new {
			email = mixedCaseEmail,
			password = TestConstants.SeedPassword
		};

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			loginRequest
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var result = await response.Content
			.ReadFromJsonAsync<LoginResponse>();
		result.Should().NotBeNull();
		Assert.NotNull(result);
		result.SessionToken.Should().NotBeNullOrEmpty();
		result.UserId.Should().NotBeEmpty();
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWithInvalidPassword() {
		var loginRequest = new {
			email = TestConstants.StaffAdminEmail,
			password = "wrong-password-at-least-6-chars"
		};

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			loginRequest
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestForNonexistentUser() {
		var loginRequest = new {
			email = "nonexistent@example.com",
			password = "any-password-at-least-6"
		};

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			loginRequest
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldWriteOneSucceededEventOnSuccessfulLogin() {
		var before =
			(await this._SignInEventsAsync(AuthAuditActions.Auth.Login.Succeeded)).Count;
		var staffUserId =
			await AuditLogTestHelper.GetUserIdByEmailAsync(
				this._Fixture.Factory,
				TestConstants.StaffAdminEmail
			);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new {
				email = TestConstants.StaffAdminEmail,
				password = TestConstants.SeedPassword,
			}
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var events =
			await this._SignInEventsAsync(AuthAuditActions.Auth.Login.Succeeded);
		events.Should().HaveCount(before + 1);
		events[0].UserId.Should().Be(staffUserId);
	}

	[Fact]
	public async Task
		ItShouldWriteOneClassifiedEventForAnUnknownAccount() {
		var email = $"ghost-{Guid.NewGuid():N}@example.com";
		const string password = "not-a-real-password-123";

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email, password }
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

		var events = await this._SignInEventsAsync(
			AuthAuditActions.Auth.Login.Failed,
			email
		);
		events.Should().HaveCount(1);
		// No account matched the email, so the event records the attempt
		// without inventing an actor.
		events[0].UserId.Should().BeNull();
		events[0].Details.Should()
			.Contain(SignInFailureReasons.UnknownAccount);
		events[0].Details.Should().NotContain(password);
		events[0].Details.Should()
			.NotContainEquivalentOf("password");
	}

	[Fact]
	public async Task
		ItShouldWriteOneClassifiedEventForAWrongPassword() {
		const string password = "wrong-password-at-least-6";

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new {
				email = TestConstants.StaffAdminEmail,
				password,
			}
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

		var events = await this._SignInEventsAsync(
			AuthAuditActions.Auth.Login.Failed,
			TestConstants.StaffAdminEmail
		);
		events.Should().NotBeEmpty();
		events[0].Details.Should()
			.Contain(SignInFailureReasons.WrongPassword);
		events[0].Details.Should().NotContain(password);
		// Same no-secret guarantee as the unknown-account event: the details
		// carry the attempted email and the classified reason, no other
		// field. (The reason's value is `wrong_password`, so a case-
		// insensitive search for the word would fail by design; what must
		// never appear is a field holding the credential.)
		var details = events[0].Details;
		details.Should().NotBeNull();
		if (details is null) {
			return;
		}
		using var parsedDetails = JsonDocument.Parse(details);
		parsedDetails.RootElement.EnumerateObject()
			.Should()
			.OnlyContain(property =>
				property.Name == "Email" || property.Name == "Reason"
			);
		events[0].UserId.Should()
			.Be(
				await AuditLogTestHelper.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				)
			);
	}

	[Fact]
	public async Task
		ItShouldWriteOneClassifiedEventForASuspendedAccount() {
		var email = $"suspended-{Guid.NewGuid():N}@example.com";
		await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			email,
			status: UserStatus.Suspended
		);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new {
				email,
				password = TestConstants.SeedPassword,
			}
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

		var events = await this._SignInEventsAsync(
			AuthAuditActions.Auth.Login.Failed,
			email
		);
		events.Should().HaveCount(1);
		events[0].Details.Should()
			.Contain(SignInFailureReasons.Suspended);
	}

	[Fact]
	public async Task
		ItShouldReturnTheSameProblemForAnUnknownAccountAndAWrongPassword() {
		var unknownEmail = $"nobody-{Guid.NewGuid():N}@example.com";

		using var unknownResponse = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new {
				email = unknownEmail,
				password = "any-password-at-least-6",
			}
		);
		using var wrongPasswordResponse =
			await this._Http.PostAsJsonAsync(
				Routes.Auth.Login,
				new {
					email = TestConstants.StaffAdminEmail,
					password = "wrong-password-at-least-6",
				}
			);

		unknownResponse.StatusCode.Should()
			.Be(wrongPasswordResponse.StatusCode);

		var unknownBody =
			await unknownResponse.Content.ReadAsStringAsync();
		var wrongPasswordBody =
			await wrongPasswordResponse.Content.ReadAsStringAsync();

		// Same status and same RFC 7807 body (only the per-request traceId
		// differs). The handler also spends the same PBKDF2 work on both
		// branches (see PasswordLogin._DummyPasswordHash); this spec asserts
		// the response, not the timing.
		using var unknownProblem = JsonDocument.Parse(unknownBody);
		using var wrongPasswordProblem =
			JsonDocument.Parse(wrongPasswordBody);
		foreach (var field in new[] {
			"type",
			"title",
			"status",
			"detail",
			"instance",
			"translationKey",
		}) {
			unknownProblem.RootElement.GetProperty(field).GetRawText()
				.Should()
				.Be(
					wrongPasswordProblem.RootElement
						.GetProperty(field)
						.GetRawText()
				);
		}
	}

	// Matches PasswordLoginResult in PassWordLogin.cs
	private record LoginResponse(
		Guid UserId,
		string SessionToken,
		DateTime SessionExpiresAt,
		double SessionExpiresInMs
	);
}
