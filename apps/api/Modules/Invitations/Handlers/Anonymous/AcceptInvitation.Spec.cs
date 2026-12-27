
using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Validation;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Anonymous;

public sealed class AcceptInvitationSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public AcceptInvitationSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData(null)]
	[InlineData("a-session-that-ended")]
	public async Task ItShouldSayTheSessionEndedWhenAcceptingWithoutALiveSession(
		string? sessionToken
	) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, $"Accept session {Guid.NewGuid():N}", maxUsers: 5
		);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, TestConstants.AliceEmail
		);
		await using var db = this._Fixture.OpenDb();
		var invitation = await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitation.Token)
		);
		if (sessionToken is not null) {
			request.WithSessionToken(sessionToken);
		}
		request.Content = JsonContent.Create(new { useExistingAccount = true });

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.InvitationSessionEnded.Value);
	}

	[Fact]
	public async Task ItShouldRefuseAcceptingWhenMembersAloneFillTheLimit() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture, $"Accept limit {Guid.NewGuid():N}", maxUsers: 1
		);
		await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, []);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
		await using var db = this._Fixture.OpenDb();
		var invitation = await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitation.Token),
			new { firstName = "Ada", lastName = "Lovelace", password = "StrongPass!123" }
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.TenantSeatLimitReached.Value);
		using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		body.RootElement.GetProperty("limit").GetInt32().Should().Be(1);
	}

	[Fact]
	public async Task
	ItShouldActivatePendingTenantAfterAcceptingTenantInvitation() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var inviteEmail = $"tenant-accept-{Guid.NewGuid():N}@example.com";

		using var createBody = JsonDocument.Parse(
			$$"""
			{
				"name": "Tenant Activation Test",
				"maxUsers": 1,
				"initialUsers": [
					{
						"email": "{{inviteEmail}}",
						"role": "owner"
					}
				]
			}
			"""
		);

		var createResponse = await TenantTestHelper.CreateTenantAsync(
			this._Http,
			staffToken,
			createBody.RootElement
		);

		createResponse.StatusCode.Should().Be(HttpStatusCode.Created);

		await using var setupDbContext = this._Fixture.OpenDb();
		var invitation = await setupDbContext.Context.Invitation
			.Where(inv =>
				inv.Email == inviteEmail &&
				inv.Scope == InvitationScope.Tenant
			)
			.SingleAsync();

		using var acceptBody = JsonDocument.Parse(
			"""
			{
				"firstName": "Tenant",
				"lastName": "Admin",
				"password": "StrongPass!123"
			}
			"""
		);

		var acceptResponse = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitation.Token),
			acceptBody.RootElement
		);

		acceptResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var accepted = await acceptResponse.Content
			.ReadFromJsonAsync<InvitationAcceptedResponse>();
		accepted.Should().NotBeNull();
		Assert.NotNull(accepted);
		accepted.TenantId.Should().Be(invitation.TenantId);
		accepted.SessionToken.Should().NotBeNullOrWhiteSpace();

		using var pickerResponse = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			Routes.Auth.GetUserTenantsForPicker,
			accepted.SessionToken
		);

		pickerResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var picker = await pickerResponse.Content
			.ReadFromJsonAsync<PickerResponse>();
		picker.Should().NotBeNull();
		Assert.NotNull(picker);
		picker.HasSuspendedTenants.Should().BeFalse();
		picker.ActiveCount.Should().Be(1);
		picker.Tenants.Should().ContainSingle(t =>
			t.Id == invitation.TenantId &&
			t.Status == "Active"
		);

		await using var assertDbContext = this._Fixture.OpenDb();
		var tenant = await assertDbContext.Context.Tenant
			.Where(t => t.Id == invitation.TenantId)
			.SingleAsync();

		tenant.Status.Should().Be(TenantStatus.Active);
	}

	[Fact]
	public async Task
	ItShouldAllowExistingTenantUserToAcceptTenantInvitationWithCurrentSession() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var existingUserToken = await this._AuthClient.LoginAsync(
			TestConstants.AliceEmail,
			TestConstants.SeedPassword
		);
		var inviteEmail = TestConstants.AliceEmail;

		using var createBody = JsonDocument.Parse(
			$$"""
			{
				"name": "Existing User Tenant Test",
				"maxUsers": 1,
				"initialUsers": [
					{
						"email": "{{inviteEmail}}",
						"role": "owner"
					}
				]
			}
			"""
		);

		var createResponse = await TenantTestHelper.CreateTenantAsync(
			this._Http,
			staffToken,
			createBody.RootElement
		);

		createResponse.StatusCode.Should().Be(HttpStatusCode.Created);

		await using var setupDbContext = this._Fixture.OpenDb();
		var invitation = await setupDbContext.Context.Invitation
			.Where(inv =>
				inv.Email == inviteEmail &&
				inv.Scope == InvitationScope.Tenant &&
				inv.Status == InvitationStatus.Pending
			)
			.OrderByDescending(inv => inv.CreatedAt)
			.FirstAsync();

		using var acceptRequest = new HttpRequestMessage(
			HttpMethod.Post,
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitation.Token)
		).WithSessionToken(existingUserToken);
		acceptRequest.Content = JsonContent.Create(new {
			useExistingAccount = true
		});

		using var acceptResponse = await this._Http.SendAsync(acceptRequest);

		acceptResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var accepted = await acceptResponse.Content
			.ReadFromJsonAsync<InvitationAcceptedResponse>();
		accepted.Should().NotBeNull();
		Assert.NotNull(accepted);
		accepted.TenantId.Should().Be(invitation.TenantId);
		accepted.UserId.Should().NotBeEmpty();
		accepted.SessionToken.Should().Be(existingUserToken);

		using var pickerResponse = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			Routes.Auth.GetUserTenantsForPicker,
			existingUserToken
		);

		pickerResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var picker = await pickerResponse.Content
			.ReadFromJsonAsync<PickerResponse>();
		picker.Should().NotBeNull();
		Assert.NotNull(picker);
		picker.Tenants.Should().Contain(t =>
					t.Id == invitation.TenantId &&
					t.Status == "Active"
				);

		await using var assertDbContext = this._Fixture.OpenDb();
		var tenant = await assertDbContext.Context.Tenant
			.Where(t => t.Id == invitation.TenantId)
			.SingleAsync();

		tenant.Status.Should().Be(TenantStatus.Active);
	}

	[Fact]
	public async Task
	ItShouldNotExposeAcceptanceExceptionDetailsWhenExistingUserAcceptanceFails() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var existingUserToken = await this._AuthClient.LoginAsync(
			TestConstants.AliceEmail,
			TestConstants.SeedPassword
		);

		using var createBody = JsonDocument.Parse(
			$$"""
			{
				"name": "Sanitized Invitation Failure {{Guid.NewGuid():N}}",
				"maxUsers": 1,
				"initialUsers": [
					{
						"email": "{{TestConstants.AliceEmail}}",
						"role": "owner"
					}
				]
			}
			"""
		);

		var createResponse = await TenantTestHelper.CreateTenantAsync(
			this._Http,
			staffToken,
			createBody.RootElement
		);
		createResponse.StatusCode.Should().Be(HttpStatusCode.Created);

		Guid invitationId;
		Guid tenantId;
		string invitationToken;
		await using (var setupScope = this._Fixture.Factory.Services.CreateAsyncScope()) {
			var dbContext = setupScope.ServiceProvider.GetRequiredService<AppDbContext>();
			var invitation = await dbContext.Invitation
				.Where(inv =>
					inv.Email == TestConstants.AliceEmail
					&& inv.Scope == InvitationScope.Tenant
					&& inv.Status == InvitationStatus.Pending
				)
				.OrderByDescending(inv => inv.CreatedAt)
				.FirstAsync();

			invitationId = invitation.GetRequiredId();
			tenantId = invitation.TenantId.GetValueOrDefault();
			invitationToken = invitation.Token;

			var tenant = await dbContext.Tenant
				.Where(item => item.Id == tenantId)
				.SingleAsync();
			tenant.IsDeleted = true;
			tenant.DeletedAt = DateTime.UtcNow;
			await dbContext.SaveChangesAsync();
		}

		using var acceptRequest = new HttpRequestMessage(
			HttpMethod.Post,
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitationToken)
		).WithSessionToken(existingUserToken);
		acceptRequest.Content = JsonContent.Create(new {
			useExistingAccount = true
		});

		using var acceptResponse = await this._Http.SendAsync(acceptRequest);

		acceptResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		acceptResponse.Content.Headers.ContentType?.MediaType.Should()
			.Be("application/problem+json");

		var responseBody = await acceptResponse.Content.ReadAsStringAsync();
		var rawExceptionMessage =
			$"Tenant {tenantId} not found for invitation {invitationId}";
		responseBody.Should().NotContain(rawExceptionMessage);

		var problem = JsonSerializer.Deserialize<AppProblemDetails>(
			responseBody,
			JsonSerializerOptions.Web
		);
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.Detail.Should().Be("Failed to accept invitation");
		problem.TranslationKey.Should().Be(ResponseKeys.BadRequest);
	}

	[Fact]
	public async Task
		ItShouldRecordTheFirstSignInWhenAcceptingAnInvitation() {
		var seeded =
			await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);

		using var acceptBody = JsonDocument.Parse(
			"""
			{
				"firstName": "First",
				"lastName": "SignIn",
				"password": "StrongPass!123"
			}
			"""
		);

		using var acceptResponse = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(seeded.Token),
			acceptBody.RootElement
		);

		acceptResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var accepted = await acceptResponse.Content
			.ReadFromJsonAsync<InvitationAcceptedResponse>();
		accepted.Should().NotBeNull();
		Assert.NotNull(accepted);

		await using var dbContext = this._Fixture.OpenDb();
		// Accepting the invitation minted the session the user lands in, so
		// it is also their first sign-in event.
		var signIn = await dbContext.Context.AuditLog
			.SingleAsync(log =>
				log.UserId == accepted.UserId
				&& log.Action == AuthAuditActions.Auth.Login.Succeeded
			);
		signIn.TargetId.Should().BeNull();
		signIn.Details.Should().BeNull();
	}

	[Theory]
	[InlineData("Pa#ss&w%rd+ 12 #tail!")]
	[InlineData("ChangeMe123!@3#Extra")]
	[InlineData("a b#c&d=e%20f+g?h/i\\j")]
	public async Task
	ItShouldKeepTheFullPasswordWhenItContainsSpecialCharacters(string password) {
		var seeded =
			await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);

		using var acceptResponse = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(seeded.Token),
			new { firstName = "Special", lastName = "Chars", password }
		);
		acceptResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		// The full password logs in...
		var token = await this._AuthClient.LoginAsync(seeded.Email, password);
		token.Should().NotBeNullOrEmpty();

		// ...and a prefix cut at any special character does not.
		var cut = password[..password.IndexOfAny(['#', '&', '%', '+', ' ', '=', '?'])];
		using var cutLogin = await this._Http.PostAsJsonAsync(
			Routes.Auth.Login,
			new { email = seeded.Email, password = cut }
		);
		cutLogin.IsSuccessStatusCode.Should().BeFalse();
	}

	[Theory]
	[InlineData("firstName")]
	[InlineData("lastName")]
	public async Task
	ItShouldReturnUnprocessableEntityWithMaxLengthCodeWhenNameExceedsLimit(string field) {
		var seeded =
			await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);
		var limit = AcceptInvitationSpec._NameLimit(field);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(seeded.Token),
			AcceptInvitationSpec._NameBody(field, new string('a', limit + 1))
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		using var problem = await JsonDocument.ParseAsync(
			await response.Content.ReadAsStreamAsync()
		);
		var error = problem.RootElement.GetProperty("errorCodes")
			.GetProperty(char.ToUpperInvariant(field[0]) + field[1..])[0];
		error.GetProperty("code").GetString().Should().Be("max_length");
		error.GetProperty("params").GetProperty("max").GetString()
			.Should().Be(limit.ToString(System.Globalization.CultureInfo.InvariantCulture));
	}

	[Theory]
	[InlineData("firstName")]
	[InlineData("lastName")]
	public async Task
	ItShouldAcceptTheInvitationWhenNameIsExactlyAtTheLimit(string field) {
		var seeded =
			await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture);

		using var response = await this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(seeded.Token),
			AcceptInvitationSpec._NameBody(
				field,
				new string('a', AcceptInvitationSpec._NameLimit(field))
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private static int _NameLimit(string field) {
		return field == "firstName"
			? UserValidationRules.FirstNameMaxLength
			: UserValidationRules.LastNameMaxLength;
	}

	private static Dictionary<string, string> _NameBody(string field, string value) {
		var body = new Dictionary<string, string> {
			["firstName"] = "First",
			["lastName"] = "Last",
			["password"] = "StrongPass!123",
		};
		body[field] = value;
		return body;
	}

	private sealed record InvitationAcceptedResponse {
		public Guid UserId { get; init; }
		public Guid? TenantId { get; init; }
		public string SessionToken { get; init; } = string.Empty;
	}

	private sealed record PickerTenantItem {
		public Guid Id { get; init; }
		public string Status { get; init; } = string.Empty;
	}

	private sealed record PickerResponse {
		public List<PickerTenantItem> Tenants { get; init; } = [];
		public int ActiveCount { get; init; }
		public bool HasSuspendedTenants { get; init; }
	}
}
