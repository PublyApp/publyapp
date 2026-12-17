
using System.Net;

using FluentAssertions;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class RemoveUserFromTenantAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public RemoveUserFromTenantAsStaffSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _GetRemoveUrl(
		string tenantId,
		string userId
	) {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Users.ForTenantAsStaff.DeleteFn(tenantId, userId)
		);
	}

	[Fact]
	public async Task
	ItShouldRemoveUserSuccessfully() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Get a regular user (not admin) to remove
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			tenantId,
			TestConstants.AcmeUserEmail
		);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(tenantId.ToString(), userId);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var result = await response.Content
			.ReadFromJsonAsync<ApiResponse>();
		result.Should().NotBeNull();
		Assert.NotNull(result);
		result.Message.Should().Contain("removed");
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenRemovingLastAdmin() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// TechStart has only ONE admin (TechStartAdminEmail)
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				staffToken,
				SeedConstants.Tenants.TechStartName
			);

		// Get the admin user
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			tenantId,
			TestConstants.TechStartAdminEmail
		);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(tenantId.ToString(), userId);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		await response.ShouldBeProblemAsync(ResponseKeys.CannotRemoveLastAdmin);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenRemovingAdminWhoseOnlyPeerIsGloballySuspended() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var seeded = await TenantTestHelper.SeedTenantAdminWithSuspendedPeerAsync(this._Fixture, "Remove Admin Tenant", "tenant-remove-admin", "tenant-remove-peer");

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			seeded.TenantId.ToString(),
			seeded.UserId.ToString()
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotRemoveLastAdmin);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenMalformedTenantId() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			"not-a-guid",
			Guid.NewGuid().ToString()
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenMalformedUserId() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			tenantId.ToString(),
			"not-a-guid"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Fact]
	public async Task
	ItShouldReturnNotFoundWhenUserNotInTenant() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Use a user from a different tenant
		var otherTenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				staffToken,
				SeedConstants.Tenants.TechStartName
			);
		var userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
			this._Http,
			staffToken,
			otherTenantId,
			TestConstants.TechStartAdminEmail
		);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(tenantId.ToString(), userId);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWithoutSession() {
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				await this._AuthClient.LoginAsStaffAdminAsync(),
				SeedConstants.Tenants.AcmeName
			);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			tenantId.ToString(),
			Guid.NewGuid().ToString()
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForTenantUser() {
		var tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				await this._AuthClient.LoginAsStaffAdminAsync(),
				SeedConstants.Tenants.AcmeName
			);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			tenantId.ToString(),
			Guid.NewGuid().ToString()
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(tenantToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var staffUserToken = await this._AuthClient.LoginAsync(
			TestConstants.StaffUserEmail,
			TestConstants.SeedPassword
		);
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				await this._AuthClient.LoginAsStaffAdminAsync(),
				SeedConstants.Tenants.AcmeName
			);

		var url = RemoveUserFromTenantAsStaffSpec._GetRemoveUrl(
			tenantId.ToString(),
			Guid.NewGuid().ToString()
		);
		var request = new HttpRequestMessage(
			HttpMethod.Delete, url
		).WithSessionToken(staffUserToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	// -- Helper methods --

	// -- Response DTOs --

	private record FindUsersResponse {
		public List<TenantUserItem> Data { get; init; }
			= [];
		public string? NextCursor { get; init; }
	}

	private record TenantUserItem {
		public string Id { get; init; } = string.Empty;
		public string Email { get; init; } = string.Empty;
		public string? FirstName { get; init; }
		public string? LastName { get; init; }
		public string? AvatarUrl { get; init; }
		public string Status { get; init; } = string.Empty;
	}

}
