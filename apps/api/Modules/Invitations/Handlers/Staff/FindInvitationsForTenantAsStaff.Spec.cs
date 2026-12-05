
using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Roles.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff {
	public sealed class FindInvitationsForTenantAsStaffSpec
		: IClassFixture<ApiFixture> {
		private readonly ApiFixture _Fixture;
		private readonly HttpClient _Http;
		private readonly TestAuthClient _AuthClient;

		public FindInvitationsForTenantAsStaffSpec(ApiFixture fixture) {
			this._Fixture = fixture;
			this._Http = fixture.HttpClient;
			this._AuthClient = new TestAuthClient(this._Http);
		}

		#region Happy Path Tests

		[Fact]
		public async Task
		ItShouldReturnOkWithTenantInvitationsList() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().NotBeNull();
		}

		[Fact]
		public async Task
		ItShouldReturnInvitationWithCorrectShape() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create a fresh invitation to ensure we have data
			string inviteeEmail =
				$"find-shape-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				inviteeEmail
			);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().NotBeEmpty();

			InvitationListItemDto? invitation = result.Data
				.FirstOrDefault(i =>
					i.Email.Equals(inviteeEmail, StringComparison.OrdinalIgnoreCase)
				);
			_ = invitation.Should().NotBeNull();
			Assert.NotNull(invitation);
			_ = invitation.Id.Should().NotBeEmpty();
			_ = invitation.Email.Should().NotBeNullOrEmpty();
			_ = invitation.Scope.Should().Be("Tenant");
			_ = invitation.RoleName.Should().BeNull();
			_ = invitation.Roles.Should().BeEmpty();
			_ = invitation.Status.Should().Be("Pending");
			_ = invitation.ExpiresAt.Should().BeAfter(DateTime.UtcNow);
			_ = invitation.CreatedAt.Should().BeBefore(DateTime.UtcNow.AddMinutes(1));
			_ = invitation.InvitedByName.Should().NotBeNullOrEmpty();
		}

		[Fact]
		public async Task
		ItShouldReturnRolesInInvitationListRows() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string inviteeEmail =
				$"tenant-list-roles-{Guid.NewGuid():N}@example.com";
			using (IServiceScope setupScope = this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = setupScope.ServiceProvider
					.GetRequiredService<AppDbContext>();

				var roleA = Role.CreateTenantRole(
					tenantId,
					name: $"tenant-role-list-a-{Guid.NewGuid():N}",
					description: "Invitation list role A"
				);
				var roleB = Role.CreateTenantRole(
					tenantId,
					name: $"tenant-role-list-b-{Guid.NewGuid():N}",
					description: "Invitation list role B"
				);

				await dbContext.Role.AddRangeAsync(roleA, roleB);
				await dbContext.SaveChangesAsync();

				var createRequest = FindInvitationsForTenantAsStaffSpec._CreateTenantInviteRequest(
					staffToken,
					tenantId.ToString(),
					new {
						email = inviteeEmail,
						roleIds = new[] {
							roleA.GetRequiredId().ToString(),
							roleB.GetRequiredId().ToString(),
						},
					}
				);

				using HttpResponseMessage createResponse =
					await this._Http.SendAsync(createRequest);
				createResponse.StatusCode.Should().Be(HttpStatusCode.Created);
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

			InvitationListItemDto? invitation = result.Data
				.FirstOrDefault(i => i.Email.Equals(inviteeEmail, StringComparison.OrdinalIgnoreCase));
			_ = invitation.Should().NotBeNull();
			Assert.NotNull(invitation);
			_ = invitation.Roles.Should().HaveCount(2);
		}

		#endregion

		#region Tenant Scoping Isolation Tests

		[Fact]
		public async Task
		ItShouldNotLeakInvitationsFromOtherTenants() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
			Guid techStartTenantId =
				await TenantTestHelper
					.GetTenantIdByNameAsync(
						this._Http,
						staffToken,
						SeedConstants.Tenants.TechStartName
					);

			// Create invitations in both tenants
			string acmeEmail =
				$"acme-isolated-{Guid.NewGuid():N}@example.com";
			string techStartEmail =
				$"techstart-isolated-{Guid.NewGuid():N}@example.com";

			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				acmeTenantId,
				acmeEmail
			);
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				techStartTenantId,
				techStartEmail
			);

			// Query Acme invitations
			string url = InvitationTestHelper.GetTenantFindUrl(acmeTenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i => i.Email.Equals(acmeEmail, StringComparison.OrdinalIgnoreCase)
						);
			_ = result.Data.Should().NotContain(
				i => i.Email.Equals(techStartEmail, StringComparison.OrdinalIgnoreCase)
			);
		}

		#endregion

		#region Cursor Pagination Tests

		[Fact]
		public async Task
		ItShouldReturnNextCursorWhenMoreResultsExist() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create multiple invitations
			for (int i = 0; i < 3; i++) {
				string email =
					$"cursor-pag-{i}-{Guid.NewGuid():N}@example.com";
				_ = await this._CreateTenantInvitationAsync(
					staffToken,
					tenantId,
					email
				);
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 1);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().HaveCount(1);
			_ = result.NextCursor.Should()
				.NotBeNullOrEmpty();
		}

		[Fact]
		public async Task
		ItShouldReturnSecondPageWhenCursorProvided() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create multiple invitations with deterministic ordering
			for (int i = 0; i < 3; i++) {
				string email =
					$"cursor-page-{i}-{Guid.NewGuid():N}@example.com";
				_ = await this._CreateTenantInvitationAsync(
					staffToken,
					tenantId,
					email
				);
				await Task.Delay(50); // Ensure distinct created_at
			}

			// Get page 1
			string url1 = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				limit: 1,
				sortId: "created_at",
				sortOrder: "desc"
			);
			HttpRequestMessage request1 = new HttpRequestMessage(
				HttpMethod.Get, url1
			).WithSessionToken(staffToken);

			using HttpResponseMessage response1 =
				await this._Http.SendAsync(request1);
			_ = response1.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			FindResponse? page1 = await response1.Content
				.ReadFromJsonAsync<FindResponse>();
			_ = page1.Should().NotBeNull();
			Assert.NotNull(page1);
			_ = page1.NextCursor.Should()
							.NotBeNullOrEmpty();

			// Get page 2
			string url2 = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				cursor: page1.NextCursor,
				limit: 1,
				sortId: "created_at",
				sortOrder: "desc"
			);
			HttpRequestMessage request2 = new HttpRequestMessage(
				HttpMethod.Get, url2
			).WithSessionToken(staffToken);

			using HttpResponseMessage response2 =
				await this._Http.SendAsync(request2);
			_ = response2.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			FindResponse? page2 = await response2.Content
				.ReadFromJsonAsync<FindResponse>();
			_ = page2.Should().NotBeNull();
			Assert.NotNull(page2);
			_ = page2.Data.Should().NotBeEmpty();

			// Page 2 should have different records than page 1
			HashSet<Guid> page1Ids = page1.Data.Select(i => i.Id).ToHashSet();
			_ = page2.Data.Should()
				.OnlyContain(i => !page1Ids.Contains(i.Id));
		}

		#endregion

		#region Validation Tests

		[Fact]
		public async Task
		ItShouldReturnBadRequestWhenTenantIdIsMalformed() {
			string staffToken =
				await this._AuthClient.LoginAsStaffAdminAsync();

			string url = InvitationTestHelper.GetTenantFindUrl("not-a-guid");
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
		}

		[Fact]
		public async Task
		ItShouldReturnBadRequestWhenCursorIsMalformed() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				cursor: "not-a-guid"
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
		}

		[Fact]
		public async Task
		ItShouldReturnBadRequestWhenCursorRecordNotFound() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			Guid nonExistentCursor = Guid.NewGuid();
			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				cursor: nonExistentCursor.ToString()
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
		}

		[Fact]
		public async Task
		ItShouldReturnBadRequestWhenSortIdIsInvalid() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				sortId: "nonexistent"
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
		}

		[Theory]
		[InlineData("pending,wat")]
		[InlineData(",")]
		public async Task
		ItShouldReturnUnprocessableEntityWhenStatusCsvIsInvalid(
			string status
		) {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				status: status
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.UnprocessableEntity);
		}

		#endregion

		#region Sort Tests

		[Theory]
		[InlineData("email", "asc")]
		[InlineData("expires_at", "desc")]
		public async Task
		ItShouldSortBySupportedFieldSuccessfully(
			string sortId,
			string sortOrder
		) {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				sortId: sortId,
				sortOrder: sortOrder,
				limit: 10
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().NotBeNull();
		}

		[Fact]
		public async Task
		ItShouldSortByAcceptedAtWithNullValues() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create invitations with mixed acceptance status
			string pendingEmail =
				$"pending-sort-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				pendingEmail
			);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				sortId: "accepted_at",
				sortOrder: "desc",
				limit: 20
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().NotBeNull();
		}

		#endregion

		[Fact]
		public async Task
		ItShouldCombineSearchStatusAndSorting() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string prefix = $"combined-filter-{Guid.NewGuid():N}";
			string firstEmail = $"{prefix}-a@example.com";
			string secondEmail = $"{prefix}-c@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				firstEmail
			);
			Guid revokedId = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				$"{prefix}-b@example.com"
			);
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				secondEmail
			);
			await this._RevokeTenantInvitationAsync(
				staffToken,
				tenantId,
				revokedId
			);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				status: "pending",
				q: prefix,
				sortId: "email",
				sortOrder: "asc",
				limit: 50
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Select(invitation => invitation.Email)
				.Should()
				.Equal(firstEmail, secondEmail);
		}

		#region Status Filter Tests

		[Fact]
		public async Task
		ItShouldFilterByPendingStatus() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create a pending invitation
			string pendingEmail =
				$"pending-filter-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				pendingEmail
			);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, status: "pending");
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i =>
								i.Email.Equals(pendingEmail, StringComparison.OrdinalIgnoreCase) &&
								i.Status == "Pending"
						);
		}

		[Fact]
		public async Task
		ItShouldFilterByAcceptedStatus() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create and accept an invitation
			string acceptedEmail =
				$"accepted-filter-{Guid.NewGuid():N}@example.com";
			Guid invitationId = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				acceptedEmail
			);

			// Accept the invitation directly via DbContext
			using (IServiceScope scope =
				this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = scope.ServiceProvider
					.GetRequiredService<AppDbContext>();
				Invitation? invitation = await dbContext.Invitation
					.FindAsync(invitationId);
				Assert.NotNull(invitation);
				invitation.Status = InvitationStatus.Accepted;
				invitation.AcceptedAt = DateTime.UtcNow;
				_ = await dbContext.SaveChangesAsync();
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, status: "accepted");
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i =>
								i.Email.Equals(acceptedEmail, StringComparison.OrdinalIgnoreCase) &&
								i.Status == "Accepted"
						);
		}

		[Fact]
		public async Task
		ItShouldFilterByRevokedStatus() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create and revoke an invitation
			string revokedEmail =
				$"revoked-filter-{Guid.NewGuid():N}@example.com";
			Guid invitationId = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				revokedEmail
			);

			await this._RevokeTenantInvitationAsync(
				staffToken,
				tenantId,
				invitationId
			);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, status: "revoked");
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i =>
								i.Email.Equals(revokedEmail, StringComparison.OrdinalIgnoreCase) &&
								i.Status == "Revoked"
						);
			_ = result.Data.Should().OnlyContain(i => i.Status == "Revoked");
		}

		[Fact]
		public async Task
		ItShouldFilterByExpiredStatus() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create an expired invitation directly via DbContext
			string expiredEmail =
				$"expired-filter-{Guid.NewGuid():N}@example.com";

			using (IServiceScope scope =
				this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = scope.ServiceProvider
					.GetRequiredService<AppDbContext>();

				Role defaultRole =
					await RoleTestHelper.GetOrCreateDefaultTenantRoleAsync(this._Fixture, tenantId);

				Users.Entities.User staffUser = await dbContext.User
					.FirstAsync(u =>
						u.Email == SeedConstants.Staff.AdminEmail
					);

				Invitation invitation = Invitation.CreateTenantInvitationWithRoles(
					expiredEmail,
					tenantId,
					new List<Guid> { defaultRole.GetRequiredId() },
					staffUser.GetRequiredId(),
					DateTime.UtcNow.AddDays(-1), // Already expired
					Guid.NewGuid().ToString("N")[..32]
				);

				_ = await dbContext.Invitation.AddAsync(invitation);
				_ = await dbContext.SaveChangesAsync();
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, status: "expired");
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i =>
								i.Email.Equals(expiredEmail, StringComparison.OrdinalIgnoreCase) &&
								i.Status == "Expired"
						);
		}

		[Fact]
		public async Task
		ItShouldFilterByMultipleStatuses() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create pending and revoked invitations
			string pendingEmail =
				$"multi-pending-{Guid.NewGuid():N}@example.com";
			string revokedEmail =
				$"multi-revoked-{Guid.NewGuid():N}@example.com";

			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				pendingEmail
			);

			Guid revokedId = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				revokedEmail
			);

			await this._RevokeTenantInvitationAsync(
				staffToken,
				tenantId,
				revokedId
			);

			// Query with multiple statuses
			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				status: "pending,revoked"
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i =>
								i.Email.Equals(pendingEmail, StringComparison.OrdinalIgnoreCase) &&
								i.Status == "Pending"
						);
			_ = result.Data.Should().Contain(
				i =>
					i.Email.Equals(revokedEmail, StringComparison.OrdinalIgnoreCase) &&
					i.Status == "Revoked"
			);
			_ = result.Data.Should().OnlyContain(i =>
				i.Status == "Pending" || i.Status == "Revoked"
			);
		}

		[Fact]
		public async Task
		ItShouldAcceptCommaSeparatedStatusesWithSpaces() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(
				tenantId,
				status: "accepted, expired"
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.OK);
		}

		[Fact]
		public async Task
		ItShouldTreatEmptyStatusAsNoFilter() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, status: "");
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			FindResponse? result = await response.Content
				.ReadFromJsonAsync<FindResponse>();
			_ = result.Should().NotBeNull();
		}

		#endregion

		#region Search Tests

		[Fact]
		public async Task
		ItShouldFilterByEmailSearch() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create invitations with distinctive email patterns
			string targetEmail =
				$"searchable-unique-{Guid.NewGuid():N}@example.com";
			string otherEmail =
				$"other-pattern-{Guid.NewGuid():N}@example.com";

			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				targetEmail
			);
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				otherEmail
			);

			string searchTerm = targetEmail.Split('@')[0];
			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, q: searchTerm);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i => i.Email.Equals(targetEmail, StringComparison.OrdinalIgnoreCase)
						);
			_ = result.Data.Should().NotContain(
				i => i.Email.Equals(otherEmail, StringComparison.OrdinalIgnoreCase)
			);
		}

		[Fact]
		public async Task
		ItShouldTrimSearchTerm() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string targetEmail =
				$"trim-test-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				targetEmail
			);

			string searchTerm = "  " + targetEmail.Split('@')[0] + "  ";
			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, q: searchTerm);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i => i.Email.Equals(targetEmail, StringComparison.OrdinalIgnoreCase)
						);
		}

		[Fact]
		public async Task
		ItShouldMatchEmailSearchCaseInsensitively() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Invitation emails are always persisted lowercase.
			string targetEmail =
				$"acme-search-case-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				targetEmail
			);

			string uppercaseSearchTerm =
				targetEmail.Split('@')[0].ToUpperInvariant();
			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, q: uppercaseSearchTerm);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i => i.Email.Equals(targetEmail, StringComparison.OrdinalIgnoreCase)
						);
		}

		[Fact]
		public async Task
		ItShouldTreatPercentSearchTermAsLiteralNotWildcard() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string firstEmail =
				$"percent-escape-a-{Guid.NewGuid():N}@example.com";
			string secondEmail =
				$"percent-escape-b-{Guid.NewGuid():N}@example.com";
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				firstEmail
			);
			_ = await this._CreateTenantInvitationAsync(
				staffToken,
				tenantId,
				secondEmail
			);

			// No seeded/created email literally contains "%". If the wildcard were
			// left unescaped, "%" would match every email in the tenant.
			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, q: "%", limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().NotContain(
							i => i.Email.Equals(firstEmail, StringComparison.OrdinalIgnoreCase)
						);
			_ = result.Data.Should().NotContain(
				i => i.Email.Equals(secondEmail, StringComparison.OrdinalIgnoreCase)
			);
		}

		#endregion

		#region Auth and Permission Tests

		[Fact]
		public async Task
		ItShouldReturnUnauthorizedWithoutSession() {
			var (_, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.Unauthorized);
		}

		[Fact]
		public async Task
		ItShouldReturnForbiddenForTenantUser() {
			var (_, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(tenantToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.Forbidden);
		}

		[Fact]
		public async Task
		ItShouldReturnForbiddenForStaffWithoutPermission() {
			var (_, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string staffUserToken =
				await this._AuthClient.LoginAsync(
					TestConstants.StaffUserEmail,
					TestConstants.SeedPassword
				);

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffUserToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.Forbidden);
		}

		#endregion

		#region Regression Linkage Tests

		[Fact]
		public async Task
		ItShouldListInvitationCreatedViaCreateEndpoint() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create via the API endpoint
			string inviteeEmail =
				$"create-then-find-{Guid.NewGuid():N}@example.com";
			string createUrl = PathUtils.Join(
				Routes.Staff.Root,
				Routes.Users.ForTenantAsStaff.InviteFn(
					tenantId.ToString()
				)
			);
			HttpRequestMessage createRequest = new HttpRequestMessage(
				HttpMethod.Post, createUrl
			).WithSessionToken(staffToken);

			createRequest.Content = JsonContent.Create(
				new {
					email = inviteeEmail
				}
			);

			using HttpResponseMessage createResponse =
				await this._Http.SendAsync(createRequest);
			_ = createResponse.StatusCode.Should()
				.Be(HttpStatusCode.Created);

			// Now find it via the list endpoint
			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			_ = result.Data.Should().Contain(
							i => i.Email.Equals(inviteeEmail, StringComparison.OrdinalIgnoreCase)
						);
		}

		#endregion

		#region Edge Case Tests

		[Fact]
		public async Task
		ItShouldReturnEmptyRoleNameWhenNoRolesAssigned() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// Create invitation directly without roles
			string noRoleEmail =
				$"no-role-{Guid.NewGuid():N}@example.com";

			using (IServiceScope scope =
				this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = scope.ServiceProvider
					.GetRequiredService<AppDbContext>();

				Users.Entities.User staffUser = await dbContext.User
					.FirstAsync(u =>
						u.Email == SeedConstants.Staff.AdminEmail
					);

				Invitation invitation = new Invitation {
					Email = noRoleEmail.ToLowerInvariant(),
					Scope = InvitationScope.Tenant,
					TenantId = tenantId,
					Token = Guid.NewGuid().ToString("N")[..32],
					ExpiresAt = DateTime.UtcNow.AddDays(7),
					InvitedByUserId = staffUser.GetRequiredId()
				};

				_ = await dbContext.Invitation.AddAsync(invitation);
				_ = await dbContext.SaveChangesAsync();
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			InvitationListItemDto? foundInvitation = result.Data
							.FirstOrDefault(i =>
								i.Email.Equals(noRoleEmail, StringComparison.OrdinalIgnoreCase)
							);
			_ = foundInvitation.Should().NotBeNull();
			Assert.NotNull(foundInvitation);
			_ = foundInvitation.RoleName.Should().BeNull();
			_ = foundInvitation.Roles.Should().BeEmpty();
		}

		[Fact]
		public async Task
		ItShouldKeepRoleNameForRoleBasedInvitations() {
			var (staffToken, tenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			string roleBasedEmail =
				$"role-based-{Guid.NewGuid():N}@example.com";

			using (IServiceScope scope =
				this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = scope.ServiceProvider
					.GetRequiredService<AppDbContext>();

				Users.Entities.User staffUser = await dbContext.User
					.FirstAsync(u => u.Email == SeedConstants.Staff.AdminEmail);

				Role defaultRole =
					await RoleTestHelper.GetOrCreateDefaultTenantRoleAsync(this._Fixture, tenantId);
				Invitation invitation = Invitation.CreateTenantInvitationWithRoles(
					roleBasedEmail,
					tenantId,
					new List<Guid> { defaultRole.GetRequiredId() },
					staffUser.GetRequiredId(),
					DateTime.UtcNow.AddDays(7),
					Guid.NewGuid().ToString("N")[..32]
				);

				_ = await dbContext.Invitation.AddAsync(invitation);
				_ = await dbContext.SaveChangesAsync();
			}

			string url = InvitationTestHelper.GetTenantFindUrl(tenantId, limit: 50);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

			InvitationListItemDto? foundInvitation = result.Data
				.FirstOrDefault(i =>
					i.Email.Equals(roleBasedEmail, StringComparison.OrdinalIgnoreCase)
				);
			_ = foundInvitation.Should().NotBeNull();
			Assert.NotNull(foundInvitation);
			_ = foundInvitation.RoleName.Should().NotBeEmpty();
			_ = foundInvitation.Roles.Should().NotBeEmpty();
		}

		[Fact]
		public async Task
		ItShouldTreatCursorFromOtherTenantAsNotFound() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
			Guid techStartTenantId =
				await TenantTestHelper
					.GetTenantIdByNameAsync(
						this._Http,
						staffToken,
						SeedConstants.Tenants.TechStartName
					);

			// Create invitation in TechStart
			string techStartEmail =
				$"techstart-cursor-{Guid.NewGuid():N}@example.com";
			Guid techStartInvitationId;
			using (IServiceScope scope =
				this._Fixture.Factory.Services.CreateScope()) {
				AppDbContext dbContext = scope.ServiceProvider
					.GetRequiredService<AppDbContext>();

				Users.Entities.User staffUser = await dbContext.User
					.FirstAsync(u =>
						u.Email == SeedConstants.Staff.AdminEmail
					);
				Role defaultRole =
					await RoleTestHelper.GetOrCreateDefaultTenantRoleAsync(this._Fixture, techStartTenantId);

				Invitation invitation = Invitation.CreateTenantInvitationWithRoles(
					techStartEmail,
					techStartTenantId,
					new List<Guid> { defaultRole.GetRequiredId() },
					staffUser.GetRequiredId(),
					DateTime.UtcNow.AddDays(7),
					Guid.NewGuid().ToString("N")[..32]
				);

				_ = await dbContext.Invitation.AddAsync(invitation);
				_ = await dbContext.SaveChangesAsync();
				techStartInvitationId = invitation.GetRequiredId();
			}

			// Try to use TechStart invitation ID as cursor in Acme query
			string url = InvitationTestHelper.GetTenantFindUrl(
				acmeTenantId,
				cursor: techStartInvitationId.ToString()
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			// Should be treated as not found, not cross-tenant leakage
			_ = response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
		}

		#endregion

		#region Multi-Page Walk

		[Fact]
		public async Task
		ItShouldWalkEveryAcceptedAtPageWithoutOverlapOrGap() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// 3 accepted invites with distinct AcceptedAt; the walk must
			// visit each once in ascending AcceptedAt order with no gap.
			var baseDate = new DateTime(
				2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
			);
			var seededIds = new List<Guid>();
			// Two rows share the same AcceptedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var seededAcceptedAt = new List<DateTime>();
			for (var i = 0; i < 3; i++) {
				var acceptedAt = i == 1 ? baseDate.AddDays(1) : baseDate;
				var id = await this._CreateTenantInvitationAsync(
					staffToken,
					acmeTenantId,
					$"tenant-inv-walk-{i}-{Guid.NewGuid():N}@example.com"
				);
				await InvitationTestHelper.SetTimestampsAsync(this._Fixture, id, acceptedAt: acceptedAt);
				seededIds.Add(id);
				seededAcceptedAt.Add(acceptedAt);
			}

			// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
			// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
			// insertion-ordered, so stable OrderBy(AcceptedAt) already matches
			// ThenBy(Id) and removing the production tiebreaker leaves the test
			// green. After the swap, the tiebreaker is actually exercised.
			await InvitationTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
			(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);

			var items = await CursorWalkAssertions.WalkAllPagesAsync<
				FindResponse,
				InvitationListItemDto
			>(
				this._Http,
				staffToken,
				cursor => InvitationTestHelper.GetTenantFindUrl(
					acmeTenantId,
					cursor: cursor,
					limit: 1,
					sortId: "accepted_at",
					sortOrder: "asc"
				),
				page => page.Data,
				page => page.NextCursor
			);
			var visitedIds = items.Select(i => i.Id).ToList();

			// The walk covers exactly our rows, each once, in order.
			var acceptedAtById = seededIds
				.Zip(seededAcceptedAt, (id, c) => (id, c))
				.ToDictionary(x => x.id, x => x.c);
			CursorWalkAssertions.ShouldVisitEachOnceInOrder(
				visitedIds,
				seededIds,
				seededIds.OrderBy(id => acceptedAtById[id]).ThenBy(id => id).ToList()
			);
		}

		[Fact]
		public async Task
		ItShouldWalkEveryCreatedAtPageWithoutOverlapOrGap() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// 3 invites with distinct CreatedAt; the walk must visit each once
			// in ascending CreatedAt order with no gap.
			var baseDate = new DateTime(
				2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
			);
			var seededIds = new List<Guid>();
			// Two rows share the same CreatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var seededCreatedAt = new List<DateTime>();
			for (var i = 0; i < 3; i++) {
				var createdAt = i == 1 ? baseDate.AddDays(1) : baseDate;
				var id = await this._CreateTenantInvitationAsync(
					staffToken,
					acmeTenantId,
					$"tenant-inv-created-{i}-{Guid.NewGuid():N}@example.com"
				);
				await InvitationTestHelper.SetTimestampsAsync(this._Fixture, id, createdAt: createdAt);
				seededIds.Add(id);
				seededCreatedAt.Add(createdAt);
			}


			// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
			// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
			// insertion-ordered, so stable OrderBy(CreatedAt) already matches
			// ThenBy(Id) and removing the production tiebreaker leaves the test
			// green. After the swap, the tiebreaker is actually exercised.
			await InvitationTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
			(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);
			var items = await CursorWalkAssertions.WalkAllPagesAsync<
				FindResponse,
				InvitationListItemDto
			>(
				this._Http,
				staffToken,
				cursor => InvitationTestHelper.GetTenantFindUrl(
					acmeTenantId,
					cursor: cursor,
					limit: 1,
					sortId: "created_at",
					sortOrder: "asc"
				),
				page => page.Data,
				page => page.NextCursor
			);
			var visitedIds = items.Select(i => i.Id).ToList();

			var createdAtById = seededIds
				.Zip(seededCreatedAt, (id, c) => (id, c))
				.ToDictionary(x => x.id, x => x.c);
			CursorWalkAssertions.ShouldVisitEachOnceInOrder(
				visitedIds,
				seededIds,
				seededIds.OrderBy(id => createdAtById[id]).ThenBy(id => id).ToList()
			);
		}

		[Fact]
		public async Task
		ItShouldWalkEveryExpiresAtPageWithoutOverlapOrGap() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// 3 invites with distinct ExpiresAt; the walk must visit each once
			// in ascending ExpiresAt order with no gap.
			var baseDate = new DateTime(
				2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
			);
			var seededIds = new List<Guid>();
			// Two rows share the same ExpiresAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var seededExpiresAt = new List<DateTime>();
			for (var i = 0; i < 3; i++) {
				var expiresAt = i == 1 ? baseDate.AddDays(1) : baseDate;
				var id = await this._CreateTenantInvitationAsync(
					staffToken,
					acmeTenantId,
					$"tenant-inv-expires-{i}-{Guid.NewGuid():N}@example.com"
				);
				await InvitationTestHelper.SetTimestampsAsync(this._Fixture, id, expiresAt: expiresAt);
				seededIds.Add(id);
				seededExpiresAt.Add(expiresAt);
			}


			// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
			// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
			// insertion-ordered, so stable OrderBy(ExpiresAt) already matches
			// ThenBy(Id) and removing the production tiebreaker leaves the test
			// green. After the swap, the tiebreaker is actually exercised.
			await InvitationTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
			(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);
			var items = await CursorWalkAssertions.WalkAllPagesAsync<
				FindResponse,
				InvitationListItemDto
			>(
				this._Http,
				staffToken,
				cursor => InvitationTestHelper.GetTenantFindUrl(
					acmeTenantId,
					cursor: cursor,
					limit: 1,
					sortId: "expires_at",
					sortOrder: "asc"
				),
				page => page.Data,
				page => page.NextCursor
			);
			var visitedIds = items.Select(i => i.Id).ToList();

			var expiresAtById = seededIds
				.Zip(seededExpiresAt, (id, e) => (id, e))
				.ToDictionary(x => x.id, x => x.e);
			CursorWalkAssertions.ShouldVisitEachOnceInOrder(
				visitedIds,
				seededIds,
				seededIds.OrderBy(id => expiresAtById[id]).ThenBy(id => id).ToList()
			);
		}

		[Fact]
		public async Task
		ItShouldWalkEveryEmailPageWithoutOverlapOrGap() {
			var (staffToken, acmeTenantId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);

			// 3 invites with distinct Email values, deliberately NOT in
			// insertion order (anti-correlated). The walk must visit each once
			// in ascending email order, so a keySelector swap to another
			// same-type field (e.g. CreatedAt) turns this assertion RED.
			var seededIds = new List<Guid>();
			var seededEmails = new List<string>();
			var emails = new[] {
					$"tenant-inv-email-c-{Guid.NewGuid():N}@example.com",
					$"tenant-inv-email-a-{Guid.NewGuid():N}@example.com",
					$"tenant-inv-email-b-{Guid.NewGuid():N}@example.com",
				};
			foreach (var email in emails) {
				var id = await this._CreateTenantInvitationAsync(
					staffToken,
					acmeTenantId,
					email
				);
				seededIds.Add(id);
				seededEmails.Add(email);
			}

			var items = await CursorWalkAssertions.WalkAllPagesAsync<
				FindResponse,
				InvitationListItemDto
			>(
				this._Http,
				staffToken,
				cursor => InvitationTestHelper.GetTenantFindUrl(
					acmeTenantId,
					cursor: cursor,
					limit: 1,
					sortId: "email",
					sortOrder: "asc"
				),
				page => page.Data,
				page => page.NextCursor
			);
			var visitedIds = items.Select(i => i.Id).ToList();
			var visitedEmails = items.Select(i => i.Email).ToList();

			var expectedOrder = seededIds
				.Zip(seededEmails, (id, email) => (id, email))
				.OrderBy(x => x.email, StringComparer.OrdinalIgnoreCase)
				.Select(x => x.id)
				.ToList();
			CursorWalkAssertions.ShouldVisitEachOnceInOrder(
				visitedIds,
				seededIds,
				expectedOrder
			);

			var visitedOrder = visitedEmails
				.Where(e => seededEmails.Contains(e, StringComparer.OrdinalIgnoreCase))
				.ToList();
			var expectedEmailOrder = seededEmails
				.OrderBy(e => e, StringComparer.OrdinalIgnoreCase)
				.ToList();
			visitedOrder.Should().Equal(expectedEmailOrder);
		}

		private async Task<Guid> _CreateTenantInvitationAsync(
		string staffToken,
		Guid tenantId,
		string email
	) {
			return await this._CreateTenantInvitationWithRolesAsync(
				staffToken,
				tenantId,
				email,
				Array.Empty<Guid>()
			);
		}

		private async Task<Guid> _CreateTenantInvitationWithRolesAsync(
			string staffToken,
			Guid tenantId,
			string email,
			IReadOnlyCollection<Guid> roleIds
		) {
			string url = PathUtils.Join(
				Routes.Staff.Root,
				Routes.Users.ForTenantAsStaff.InviteFn(
					tenantId.ToString()
				)
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Post, url
			).WithSessionToken(staffToken);


			var body = new {
				email,
				roleIds = roleIds.Select(x => x.ToString()).ToArray()
			};

			request.Content = JsonContent.Create(body);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);
			_ = response.StatusCode.Should().Be(HttpStatusCode.Created);

			InvitationCreatedResponse? responseBody = await response.Content
				.ReadFromJsonAsync<InvitationCreatedResponse>();
			_ = responseBody.Should().NotBeNull();

			Assert.NotNull(responseBody);
			return responseBody.InvitationId;
		}

		private static HttpRequestMessage _CreateTenantInviteRequest(
			string sessionToken,
			string tenantId,
			object body
		) {
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Post,
				PathUtils.Join(
					Routes.Staff.Root,
					Routes.Users.ForTenantAsStaff.InviteFn(tenantId)
				)
			);

			request = request.WithSessionToken(sessionToken);
			request.Content = JsonContent.Create(body);

			return request;
		}

		private async Task _RevokeTenantInvitationAsync(
		string staffToken,
		Guid tenantId,
		Guid invitationId
	) {
			string revokeUrl = PathUtils.Join(
				Routes.Staff.Root,
				Routes.Invitations.ForTenantAsStaff.RevokeByIdFn(
					tenantId.ToString(),
					invitationId.ToString()
				)
			);
			HttpRequestMessage request = new HttpRequestMessage(
				HttpMethod.Delete,
				revokeUrl
			).WithSessionToken(staffToken);

			using HttpResponseMessage response =
				await this._Http.SendAsync(request);

			_ = response.StatusCode.Should().Be(HttpStatusCode.OK);
		}

		#endregion

		#region Response DTOs

		private record FindResponse {
			public List<InvitationListItemDto> Data { get; init; } = [];
			public string? NextCursor { get; init; }
		}

		private record InvitationListItemDto {
			public Guid Id { get; init; }
			public string Email { get; init; } = string.Empty;
			public string Scope { get; init; } = string.Empty;
			public string RoleName { get; init; } = string.Empty;
			public List<InvitationRoleDto> Roles { get; init; } = [];
			public string Status { get; init; } = string.Empty;
			public DateTime ExpiresAt { get; init; }
			public DateTime? AcceptedAt { get; init; }
			public DateTime CreatedAt { get; init; }
			public string? InvitedByName { get; init; }
		}

		private record InvitationRoleDto {
			public Guid Id { get; init; }
			public string Name { get; init; } = string.Empty;
		}

		private record InvitationCreatedResponse {
			public Guid InvitationId { get; init; }
			public DateTime ExpiresAt { get; init; }
		}

		#endregion
	}
}
