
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

namespace PublyApp.Api.Modules.Users.Handlers.Staff {
	public sealed class SuspendTenantUserAsStaffSpec : IClassFixture<ApiFixture> {
		private readonly ApiFixture _Fixture;
		private readonly HttpClient _Http;
		private readonly TestAuthClient _AuthClient;

		public SuspendTenantUserAsStaffSpec(ApiFixture fixture) {
			this._Fixture = fixture;
			this._Http = fixture.HttpClient;
			this._AuthClient = new TestAuthClient(this._Http);
		}

		private static string _GetSuspendUrl(string tenantId, string userId) {
			return PathUtils.Join(
				Routes.Staff.Root,
				Routes.Users.ForTenantAsStaff.SuspendFn(tenantId, userId)
			);
		}

		[Fact]
		public async Task ItShouldSuspendActiveTenantUser() {
			// Arrange
			var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
				SeedConstants.Tenants.AcmeName
			);
			string userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
				this._Http, staffToken, tenantId, TestConstants.AcmeUserEmail
			);

			// Act
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), userId);
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.OK);
			SuspendTenantUserResult? result = await response.Content.ReadFromJsonAsync<SuspendTenantUserResult>();
			_ = result.Should().NotBeNull();
			Assert.NotNull(result);
			_ = result.Status.Should().Be(TenantUserStatus.Suspended);
		}

		[Fact]
		public async Task ItShouldSayTheUserIsAlreadySuspendedWhenSuspendingTwice() {
			// Arrange
			string staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
			Guid tenantId = await TenantTestHelper.SeedTenantAsync(
				this._Fixture,
				$"Suspend twice {Guid.NewGuid():N}"
			);
			string email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, []);
			string userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
				this._Http, staffToken, tenantId, email
			);
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), userId);
			using HttpResponseMessage first = await this._Http.SendAsync(
				new HttpRequestMessage(HttpMethod.Post, url).WithSessionToken(staffToken)
			);
			_ = first.StatusCode.Should().Be(HttpStatusCode.OK);

			// Act
			using HttpResponseMessage response = await this._Http.SendAsync(
				new HttpRequestMessage(HttpMethod.Post, url).WithSessionToken(staffToken)
			);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.Conflict);
			AppProblemDetails? problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
			Assert.NotNull(problem);
			_ = problem.TranslationKey.Should().Be(ResponseKeys.UserAlreadySuspended);
		}

		[Fact]
		public async Task ItShouldReturnNotFoundForNonexistentUser() {
			// Arrange
			var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
				SeedConstants.Tenants.AcmeName
			);
			Guid nonexistentUserId = Guid.NewGuid();

			// Act
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), nonexistentUserId.ToString());
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		}

		[Fact]
		public async Task ItShouldReturnBadRequestWhenSuspendingLastAdmin() {
			// Arrange - TechStart has only ONE admin
			var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
				SeedConstants.Tenants.TechStartName
			);
			string userId = await TenantUserTestHelper.GetUserIdByEmailAsync(
				this._Http, staffToken, tenantId, TestConstants.TechStartAdminEmail
			);

			// Act
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), userId);
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
			AppProblemDetails? problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
			Assert.NotNull(problem);
			_ = problem.TranslationKey.Should().Be(ResponseKeys.CannotSuspendLastAdmin);
		}

		[Fact]
		public async Task
		ItShouldReturnBadRequestWhenSuspendingAdminWhoseOnlyPeerIsGloballySuspended() {
			string staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
			var seeded = await TenantTestHelper.SeedTenantAdminWithSuspendedPeerAsync(this._Fixture, "Suspend Admin Tenant", "tenant-suspend-admin", "tenant-suspend-peer");

			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(
				seeded.TenantId.ToString(),
				seeded.UserId.ToString()
			);
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			_ = response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
			AppProblemDetails? problem = await response.Content
				.ReadFromJsonAsync<AppProblemDetails>();
			Assert.NotNull(problem);
			_ = problem.TranslationKey.Should()
							.Be(ResponseKeys.CannotSuspendLastAdmin);
		}

		[Fact]
		public async Task ItShouldReturnBadRequestForMalformedTenantId() {
			// Arrange
			string staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

			// Act
			string url = PathUtils.Join(Routes.Staff.Root, "/tenants/invalid-uuid/users/abc/suspend");
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
			AppProblemDetails? problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
			Assert.NotNull(problem);
			_ = problem.TranslationKey.Should().Be(ResponseKeys.MalformedId);
		}

		[Fact]
		public async Task ItShouldReturnBadRequestForMalformedUserId() {
			// Arrange
			var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
				SeedConstants.Tenants.AcmeName
			);

			// Act
			string url = PathUtils.Join(
				Routes.Staff.Root,
				$"/tenants/{tenantId}/users/invalid-uuid/suspend"
			);
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
			AppProblemDetails? problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
			Assert.NotNull(problem);
			_ = problem.TranslationKey.Should().Be(ResponseKeys.MalformedId);
		}

		[Fact]
		public async Task ItShouldReturnUnauthorizedWithoutSession() {
			// Arrange
			Guid tenantId = await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				await this._AuthClient.LoginAsStaffAdminAsync(),
				SeedConstants.Tenants.AcmeName
			);

			// Act
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), Guid.NewGuid().ToString());
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
		}

		[Fact]
		public async Task ItShouldReturnForbiddenForTenantUser() {
			// Arrange
			string tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();
			Guid tenantId = await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				await this._AuthClient.LoginAsStaffAdminAsync(),
				SeedConstants.Tenants.AcmeName
			);

			// Act
			string url = SuspendTenantUserAsStaffSpec._GetSuspendUrl(tenantId.ToString(), Guid.NewGuid().ToString());
			HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(tenantToken);
			using HttpResponseMessage response = await this._Http.SendAsync(request);

			// Assert
			_ = response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		}

		// Helper methods
		private record FindUsersResponse {
			public List<TenantUserItem> Data { get; init; } = [];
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
}
