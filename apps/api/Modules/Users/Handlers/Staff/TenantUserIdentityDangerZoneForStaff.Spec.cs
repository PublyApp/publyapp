
using System.Net;

using FluentAssertions;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class TenantUserIdentityDangerZoneForStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantUserIdentityDangerZoneForStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _GetDetailsUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			"/tenant-users",
			$"/{userId}"
		);
	}

	private static string _GetEmailUrl(string userId) {
		return PathUtils.Join(
			TenantUserIdentityDangerZoneForStaffSpec._GetDetailsUrl(userId),
			"/email"
		);
	}

	private static string _GetSuspendUrl(string userId) {
		return PathUtils.Join(
			TenantUserIdentityDangerZoneForStaffSpec._GetDetailsUrl(userId),
			"/suspend"
		);
	}

	private static string _GetReactivateUrl(string userId) {
		return PathUtils.Join(
			TenantUserIdentityDangerZoneForStaffSpec._GetDetailsUrl(userId),
			"/reactivate"
		);
	}

	[Fact]
	public async Task
	ItShouldGloballySuspendAndReactivateTenantUserIdentity() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			tenantId,
			TestConstants.AcmeUserEmail
		);

		using var suspendRequest = new HttpRequestMessage(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetSuspendUrl(userId)
		).WithSessionToken(staffToken);
		using var suspendResponse = await this._Http.SendAsync(suspendRequest);

		suspendResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		var suspendedResult = await suspendResponse.Content
			.ReadFromJsonAsync<TenantUserDetailsResponse>();
		suspendedResult.Should().NotBeNull();
		Assert.NotNull(suspendedResult);
		suspendedResult.Status.Should().Be("Suspended");

		using var detailsRequest = new HttpRequestMessage(
			HttpMethod.Get,
			TenantUserIdentityDangerZoneForStaffSpec._GetDetailsUrl(userId)
		).WithSessionToken(staffToken);
		using var detailsResponse = await this._Http.SendAsync(detailsRequest);
		var details = await detailsResponse.Content
			.ReadFromJsonAsync<TenantUserDetailsResponse>();
		details.Should().NotBeNull();
		Assert.NotNull(details);
		details.Status.Should().Be("Suspended");

		using var reactivateRequest = new HttpRequestMessage(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetReactivateUrl(userId)
		).WithSessionToken(staffToken);
		using var reactivateResponse =
			await this._Http.SendAsync(reactivateRequest);

		reactivateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		var reactivatedResult = await reactivateResponse.Content
			.ReadFromJsonAsync<TenantUserDetailsResponse>();
		reactivatedResult.Should().NotBeNull();
		Assert.NotNull(reactivatedResult);
		reactivatedResult.Status.Should().Be("Active");
	}

	[Fact]
	public async Task
	ItShouldUpdateTenantUserIdentityEmail() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			tenantId,
			TestConstants.AcmeUserEmail
		);
		var newEmail = $"tenant-user-email-{Guid.NewGuid():N}@example.com";

		try {
			using var request = new HttpRequestMessage(
				HttpMethod.Patch,
				TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl(userId)
			).WithSessionToken(staffToken);
			request.Content = JsonContent.Create(new { email = newEmail });

			using var response = await this._Http.SendAsync(request);

			response.StatusCode.Should().Be(HttpStatusCode.OK);
			var result = await response.Content
				.ReadFromJsonAsync<TenantUserDetailsResponse>();
			result.Should().NotBeNull();
			Assert.NotNull(result);
			result.Id.ToString().Should().Be(userId);
			result.Email.Should().Be(newEmail);
		} finally {
			using var resetRequest = new HttpRequestMessage(
				HttpMethod.Patch,
				TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl(userId)
			).WithSessionToken(staffToken);
			resetRequest.Content = JsonContent.Create(
				new { email = TestConstants.AcmeUserEmail }
			);

			using var resetResponse = await this._Http.SendAsync(resetRequest);
			if (resetResponse.StatusCode != HttpStatusCode.NotFound) {
				resetResponse.EnsureSuccessStatusCode();
			}
		}
	}

	[Fact]
	public async Task
	ItShouldReturnValidationProblemWhenTenantUserEmailIsAlreadyInUse() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			tenantId,
			TestConstants.AcmeUserEmail
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl(userId)
		).WithSessionToken(staffToken);
		request.Content = JsonContent.Create(
			new { email = TestConstants.StaffAdminEmail }
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.EmailAlreadyInUse);
		problem.Errors.Should().ContainKey("email");
	}

	[Fact]
	public async Task
	ItShouldReturnValidationProblemWhenTenantUserEmailIsInvalid() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl(Guid.NewGuid().ToString())
		).WithSessionToken(staffToken);
		request.Content = JsonContent.Create(
			new { email = "not-an-email" }
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenTenantUserEmailUserIdIsMalformed() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl("not-a-guid")
		).WithSessionToken(staffToken);
		request.Content = JsonContent.Create(
			new { email = $"tenant-email-{Guid.NewGuid():N}@example.com" }
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Fact]
	public async Task
	ItShouldReturnNotFoundWhenTenantUserEmailUserDoesNotExist() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			TenantUserIdentityDangerZoneForStaffSpec._GetEmailUrl(Guid.NewGuid().ToString())
		).WithSessionToken(staffToken);
		request.Content = JsonContent.Create(
			new { email = $"tenant-email-{Guid.NewGuid():N}@example.com" }
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await response.ShouldBeProblemAsync(ResponseKeys.NotFound);
	}

	[Theory]
	[InlineData("suspend")]
	[InlineData("reactivate")]
	public async Task
	ItShouldReturnBadRequestWhenTenantUserIdentityActionUserIdIsMalformed(
		string action
	) {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetIdentityActionUrl(action, "not-a-guid"),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Theory]
	[InlineData("suspend")]
	[InlineData("reactivate")]
	public async Task
	ItShouldReturnNotFoundWhenTenantUserIdentityActionUserDoesNotExist(
		string action
	) {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetIdentityActionUrl(action, Guid.NewGuid().ToString()),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await response.ShouldBeProblemAsync(ResponseKeys.NotFound);
	}

	[Fact]
	public async Task
	ItShouldReturnConflictWhenGloballySuspendingAlreadySuspendedTenantUser() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId = await this._SeedTenantUserIdentityAsync(UserStatus.Suspended);

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetSuspendUrl(userId.ToString()),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserAlreadySuspended);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenGloballySuspendingLastActiveTenantAdmin() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var (adminUserId, _) = await TenantTestHelper.SeedTenantAdminWithSuspendedPeerAsync(
			this._Fixture,
			"Danger Zone Admin Tenant",
			"tenant-user-admin-danger-zone",
			"tenant-user-suspended-admin-peer"
		);

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetSuspendUrl(adminUserId.ToString()),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotSuspendLastAdmin);
	}

	[Fact]
	public async Task
	ItShouldGloballySuspendAnAdminWhenAnotherUsableAdminRemainsInTheTenant() {
		// #2737 — the last-admin check runs a nested usable-membership subquery in SQL:
		// an active full-access peer in the same tenant must let the suspension through.
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var (adminUserId, tenantId) = await TenantTestHelper.SeedTenantAdminWithSuspendedPeerAsync(
			this._Fixture,
			"Danger Zone Admin Pair Tenant",
			"tenant-user-admin-pair",
			"tenant-user-suspended-pair-peer"
		);
		_ = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			$"tenant-user-active-peer-{Guid.NewGuid():N}@example.com",
			"Active",
			"Peer",
			fullAccess: true
		);

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetSuspendUrl(adminUserId.ToString()),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnConflictWhenReactivatingActiveTenantUser() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId = await this._SeedTenantUserIdentityAsync(UserStatus.Active);

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Post,
			TenantUserIdentityDangerZoneForStaffSpec._GetReactivateUrl(userId.ToString()),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserNotSuspended);
	}

	private async Task<Guid> _SeedTenantUserIdentityAsync(UserStatus status) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Danger Zone Tenant {Guid.NewGuid():N}",
			code: Guid.NewGuid().ToString("N")[..12],
			maxUsers: 100
		);

		return await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			$"tenant-user-danger-zone-{Guid.NewGuid():N}@example.com",
			"Tenant",
			"Danger Zone",
			status
		);
	}

	private static string _GetIdentityActionUrl(
		string action,
		string userId
	) {
		if (action == "suspend") {
			return TenantUserIdentityDangerZoneForStaffSpec._GetSuspendUrl(userId);
		}
		if (action == "reactivate") {
			return TenantUserIdentityDangerZoneForStaffSpec._GetReactivateUrl(userId);
		}

		throw new InvalidOperationException(
			$"Unsupported identity action '{action}'."
		);
	}
	private sealed record TenantUserDetailsResponse {
		public Guid Id { get; init; }
		public string Email { get; init; } = string.Empty;
		public string Status { get; init; } = string.Empty;
	}
}
