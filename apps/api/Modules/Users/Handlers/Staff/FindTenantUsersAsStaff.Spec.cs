
using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class FindTenantUsersAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindTenantUsersAsStaffSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldReturnOkWithDefaultCursorPagination() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Should().NotBeEmpty();
	}

	[Fact]
	public async Task
	ItShouldReturnNextCursorWhenMoreResultsExist() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(tenantId, limit: 1);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Count.Should().Be(1);
		result.NextCursor.Should()
			.NotBeNullOrEmpty();
	}

	[Fact]
	public async Task
	ItShouldTreatABarePercentSearchAsALiteralCharacterNotAWildcardForEveryRow() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];
		var tenantId = await this._SeedTenantWithSearchFixtureAsync(marker);

		var url = TenantUserTestHelper.GetFindUrl(tenantId, search: "%");
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

		// If '%' were interpolated unescaped into the ILIKE pattern, "%%%"
		// collapses to a bare wildcard matching every row. Escaped, only the
		// user whose name literally contains '%' may match.
		result.Data.Should().ContainSingle(u => u.FirstName == $"Has%Percent{marker}");
		result.Data.Should().NotContain(u => u.FirstName == $"NoPercentAtAll{marker}");
	}

	/// <summary>
	/// Regression for the front-2 step-4b review (BLOCKER 1): the tenant-users candidate
	/// list is shared by both the tenant Users page (which links via the global user id) and
	/// the Assign-members drawer (which must resolve/assign/unassign by user_account_id). The
	/// two ids are independent UUIDs — this pins that the response carries both, and that they
	/// are NOT equal for a genuine tenant member, so a caller can never mistake one for the
	/// other.
	/// </summary>
	[Fact]
	public async Task
	ItShouldExposeBothTheGlobalUserIdAndTheDistinctUserAccountId() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];

		await using var db = this._Fixture.OpenDb();

		var tenant = new Tenants.Entities.Tenant {
			Name = $"Tenant Identity Fixture {marker}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 10,
		};
		await db.Context.Tenant.AddAsync(tenant);
		await db.Context.SaveChangesAsync();
		var tenantId = tenant.GetRequiredId();

		var user = new User {
			Email = $"tenant-identity-{marker}@example.com",
			Password = "unused",
			FirstName = "Identity",
			LastName = "Fixture",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		await db.Context.User.AddAsync(user);
		await db.Context.SaveChangesAsync();
		var userId = user.GetRequiredId();

		var account = UserAccount.CreateTenantAccount(userId, tenantId);
		await db.Context.UserAccount.AddAsync(account);
		await db.Context.SaveChangesAsync();
		var userAccountId = account.GetRequiredId();

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

		var item = result.Data.Should()
			.ContainSingle(u => u.Id == userId.ToString())
			.Subject;

		item.UserAccountId.Should().Be(userAccountId.ToString());
		item.UserAccountId.Should().NotBe(item.Id);
	}

	private async Task<Guid> _SeedTenantWithSearchFixtureAsync(string marker) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Tenant Find Search Fixture {marker}"
		);

		_ = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			firstName: $"Has%Percent{marker}",
			lastName: "Search"
		);
		_ = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			firstName: $"NoPercentAtAll{marker}",
			lastName: "Search"
		);

		return tenantId;
	}

	[Theory]
	[InlineData("not-a-guid", null, null)]
	[InlineData(null, "not-a-guid", null)]
	[InlineData(null, "11111111-1111-1111-1111-111111111111", null)]
	[InlineData(null, null, "nonexistent")]
	public async Task
	ItShouldReturnBadRequestForInvalidQuery(
		string? rawTenantId,
		string? cursor,
		string? sortId
	) {
		string staffToken;
		string tenantId;
		if (rawTenantId is not null) {
			staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
			tenantId = rawTenantId;
		} else {
			var (token, acmeId) = await this._AuthClient
				.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
			staffToken = token;
			tenantId = acmeId.ToString();
		}

		var url = TenantUserTestHelper.GetFindUrl(
			tenantId,
			cursor: cursor,
			sortId: sortId
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task
	ItShouldFindAnOwnerOlderThanFiftyOtherMembersWithTheAccessFilter() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Tenant Access Fixture {marker}"
		);
		var start = new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc);
		var ownerId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			firstName: $"Owner{marker}",
			fullAccess: true,
			createdAt: start
		);
		for (var i = 1; i <= 52; i++) {
			_ = await TenantUserTestHelper.SeedTenantUserAsync(
				this._Fixture,
				tenantId,
				firstName: $"Member{marker}",
				createdAt: start.AddMinutes(i)
			);
		}

		// Without the filter the newest page of 50 does not reach the owner.
		var plain = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(tenantId, limit: 50, sortId: "created_at", sortOrder: "desc"),
			staffToken
		);
		plain.Data.Should().NotContain(u => u.Id == ownerId.ToString());

		var owners = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(
				tenantId, limit: 50, sortId: "created_at", sortOrder: "desc", access: "full_access"
			),
			staffToken
		);
		owners.Data.Should().ContainSingle().Which.Id.Should().Be(ownerId.ToString());

		var standard = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(tenantId, limit: 100, access: "standard"),
			staffToken
		);
		standard.Data.Should().HaveCount(52).And.OnlyContain(u => !u.IsFullAccess);

		var both = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(tenantId, limit: 100, access: "full_access,standard"),
			staffToken
		);
		both.Data.Should().HaveCount(53);
	}

	[Fact]
	public async Task
	ItShouldCombineTheAccessFilterWithSearchAndPageThroughIt() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Tenant Access Page Fixture {marker}"
		);
		for (var i = 0; i < 3; i++) {
			_ = await TenantUserTestHelper.SeedTenantUserAsync(
				this._Fixture, tenantId, firstName: $"Owner{marker}", fullAccess: true
			);
			_ = await TenantUserTestHelper.SeedTenantUserAsync(
				this._Fixture, tenantId, firstName: $"Member{marker}"
			);
		}

		var searched = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(tenantId, search: $"Owner{marker}", access: "standard"),
			staffToken
		);
		searched.Data.Should().BeEmpty();

		var owners = await CursorWalkAssertions.WalkAllPagesAsync<FindResponse, TenantUserItemDto>(
			this._Http,
			staffToken,
			cursor => TenantUserTestHelper.GetFindUrl(
				tenantId, cursor: cursor, limit: 2, search: marker, access: "full_access"
			),
			page => page.Data,
			page => page.NextCursor
		);
		owners.Should().HaveCount(3).And.OnlyContain(u => u.IsFullAccess);
		owners.Select(u => u.Id).Should().OnlyHaveUniqueItems();
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityForAnUnknownAccessFilter() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			TenantUserTestHelper.GetFindUrl(tenantId, access: "admin"),
			staffToken
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenStatusIsPending() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(
			tenantId,
			status: "pending"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldReturnOkWhenStatusIsWhitespace() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(
			tenantId,
			status: "%20"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWithoutSession() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForTenantUser() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(tenantToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var staffUserToken =
			await this._AuthClient.LoginAsync(
				TestConstants.StaffUserEmail,
				TestConstants.SeedPassword
			);

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(staffUserToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldFilterTenantUsersByMultipleStatusesWhenCommaSeparated() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using (
			var scope =
				this._Fixture.Factory.Services.CreateScope()
		) {
			var dbContext = scope.ServiceProvider
				.GetRequiredService<AppDbContext>();

			var tenantIdGuid = await dbContext.Tenant
				.Where(t => t.Name == SeedConstants.Tenants.AcmeName)
				.Select(t => t.Id)
				.FirstAsync();
			var acmeMembership = await dbContext.UserAccount
				.FirstAsync(ua =>
					ua.TenantId == tenantIdGuid
					&& ua.Scope == AccountScope.Tenant
					&& ua.User.Email == SeedConstants.Tenants.AcmeUserEmail
				);
			acmeMembership.Status = AccountStatus.Suspended;
			await dbContext.SaveChangesAsync();
		}

		var url = TenantUserTestHelper.GetFindUrl(
			tenantId,
			status: "active,suspended"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Should().NotBeEmpty();
		result.Data.Select(user => user.Status)
			.Should()
			.OnlyContain(status =>
				status == "Active"
				|| status == "Suspended"
			);
		result.Data.Select(user => user.Status)
			.Should()
			.Contain("Active");
		result.Data.Select(user => user.Status)
			.Should()
			.Contain("Suspended");
	}

	[Fact]
	public async Task
	ItShouldKeepSuspendedTenantUsersVisibleInDefaultList() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using (
			var scope =
				this._Fixture.Factory.Services.CreateScope()
		) {
			var dbContext = scope.ServiceProvider
				.GetRequiredService<AppDbContext>();

			var tenantIdGuid = await dbContext.Tenant
				.Where(t => t.Name == SeedConstants.Tenants.AcmeName)
				.Select(t => t.Id)
				.FirstAsync();
			var acmeMembership = await dbContext.UserAccount
				.FirstAsync(ua =>
					ua.TenantId == tenantIdGuid
					&& ua.Scope == AccountScope.Tenant
					&& ua.User.Email == SeedConstants.Tenants.AcmeUserEmail
				);
			acmeMembership.Status = AccountStatus.Suspended;
			await dbContext.SaveChangesAsync();
		}

		var url = TenantUserTestHelper.GetFindUrl(tenantId);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Should().Contain(user =>
					string.Equals(
						user.Email,
						SeedConstants.Tenants.AcmeUserEmail,
						StringComparison.OrdinalIgnoreCase
					)
					&& user.Status == "Suspended"
				);
	}

	[Fact]
	public async Task
	ItShouldReturnGloballySuspendedStatusWhenUserIsGloballySuspendedAndMembershipIsActive() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetTenantUserStatesAsync(
			tenantId,
			SeedConstants.Tenants.AcmeUserEmail,
			isMembershipSuspended: false,

			userStatus: UserStatus.Suspended
		);

		try {
			var url = TenantUserTestHelper.GetFindUrl(tenantId);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			result.Data.Should().Contain(user =>
							string.Equals(
								user.Email,
								SeedConstants.Tenants.AcmeUserEmail,
								StringComparison.OrdinalIgnoreCase
							)
							&& user.Status == "GloballySuspended"
						);
		} finally {
			await this._SetTenantUserStatesAsync(
				tenantId,
				SeedConstants.Tenants.AcmeUserEmail,
				isMembershipSuspended: false,

				userStatus: UserStatus.Active
			);
		}
	}

	[Fact]
	public async Task
	ItShouldReturnGloballySuspendedStatusWhenUserIsGloballySuspendedAndMembershipIsSuspended() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetTenantUserStatesAsync(
			tenantId,
			SeedConstants.Tenants.AcmeUserEmail,
			isMembershipSuspended: true,
			userStatus: UserStatus.Suspended
		);

		try {
			var url = TenantUserTestHelper.GetFindUrl(tenantId);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			result.Data.Should().Contain(user =>
							string.Equals(
								user.Email,
								SeedConstants.Tenants.AcmeUserEmail,
								StringComparison.OrdinalIgnoreCase
							)
							&& user.Status == "GloballySuspended"
						);
		} finally {
			await this._SetTenantUserStatesAsync(
				tenantId,
				SeedConstants.Tenants.AcmeUserEmail,
				isMembershipSuspended: false,

				userStatus: UserStatus.Active
			);
		}
	}

	[Fact]
	public async Task
	ItShouldExcludeGloballySuspendedUsersFromActiveAndSuspendedFilters() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetTenantUserStatesAsync(
			tenantId,
			SeedConstants.Tenants.AcmeUserEmail,
			isMembershipSuspended: false,

			userStatus: UserStatus.Suspended
		);

		try {
			var activeRequest = new HttpRequestMessage(
				HttpMethod.Get,
				TenantUserTestHelper.GetFindUrl(tenantId, status: "active")
			).WithSessionToken(staffToken);

			using var activeResponse =
				await this._Http.SendAsync(activeRequest);

			activeResponse.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			var activeResult = await activeResponse.Content
				.ReadFromJsonAsync<FindResponse>();
			activeResult.Should().NotBeNull();
			Assert.NotNull(activeResult);
			activeResult.Data.Should().NotContain(user =>
							string.Equals(
								user.Email,
								SeedConstants.Tenants.AcmeUserEmail,
								StringComparison.OrdinalIgnoreCase
							)
						);

			var suspendedRequest = new HttpRequestMessage(
				HttpMethod.Get,
				TenantUserTestHelper.GetFindUrl(tenantId, status: "suspended")
			).WithSessionToken(staffToken);

			using var suspendedResponse =
				await this._Http.SendAsync(suspendedRequest);

			suspendedResponse.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			var suspendedResult = await suspendedResponse.Content
				.ReadFromJsonAsync<FindResponse>();
			suspendedResult.Should().NotBeNull();
			Assert.NotNull(suspendedResult);
			suspendedResult.Data.Should().NotContain(user =>
							string.Equals(
								user.Email,
								SeedConstants.Tenants.AcmeUserEmail,
								StringComparison.OrdinalIgnoreCase
							)
						);
		} finally {
			await this._SetTenantUserStatesAsync(
				tenantId,
				SeedConstants.Tenants.AcmeUserEmail,
				isMembershipSuspended: false,

				userStatus: UserStatus.Active
			);
		}
	}

	[Fact]
	public async Task
	ItShouldReturnOnlyGloballySuspendedUsersWhenStatusFilterIsGloballySuspended() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetTenantUserStatesAsync(
			tenantId,
			SeedConstants.Tenants.AcmeUserEmail,
			isMembershipSuspended: false,

			userStatus: UserStatus.Suspended
		);

		try {
			var url = TenantUserTestHelper.GetFindUrl(
				tenantId,
				status: "globally_suspended"
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
			result.Data.Should().NotBeEmpty();
			result.Data.Should().OnlyContain(user =>
				user.Status == "GloballySuspended"
			);
			result.Data.Should().Contain(user =>
				string.Equals(
					user.Email,
					SeedConstants.Tenants.AcmeUserEmail,
					StringComparison.OrdinalIgnoreCase
				)
			);
		} finally {
			await this._SetTenantUserStatesAsync(
				tenantId,
				SeedConstants.Tenants.AcmeUserEmail,
				isMembershipSuspended: false,

				userStatus: UserStatus.Active
			);
		}
	}

	[Fact]
	public async Task
	ItShouldMarkTheTenantFullAccessOwnerInTheList() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var url = TenantUserTestHelper.GetFindUrl(tenantId, limit: 100);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

		var owner = result.Data.Should()
			.ContainSingle(user =>
				string.Equals(
					user.Email,
					SeedConstants.Tenants.AcmeAdminEmail,
					StringComparison.OrdinalIgnoreCase
				)
			)
			.Subject;
		owner.IsFullAccess.Should().BeTrue();
		owner.Roles.Should().Contain(SystemRoleNames.TenantFullAccess);

		var member = result.Data.Should()
			.ContainSingle(user =>
				string.Equals(
					user.Email,
					SeedConstants.Tenants.AcmeUserEmail,
					StringComparison.OrdinalIgnoreCase
				)
			)
			.Subject;
		member.IsFullAccess.Should().BeFalse();
	}

	[Fact]
	public async Task
	ItShouldSortByStatusWithoutServerError() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var result = await this._Http.GetOkAsync<FindResponse>(
			TenantUserTestHelper.GetFindUrl(tenantId, sortId: "status", sortOrder: "desc"),
			staffToken
		);
		result.Data.Should().NotBeEmpty();
	}

	private Task _SetTenantUserStatesAsync(
		Guid tenantId,
		string email,
		bool isMembershipSuspended,
		UserStatus userStatus
	) {
		return TenantUserTestHelper.SetStatesAsync(
			this._Fixture,
			tenantId,
			email,
			isMembershipSuspended,
			userStatus
		);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryCreatedAtPageWithoutOverlapOrGap() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// 3 users with distinct account CreatedAt; the walk must visit each
		// once in ascending CreatedAt order, with no gap or duplicate.
		var baseDate = new DateTime(
			2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
		);
		// The sort key for created_at is User.CreatedAt (see
		// TenantUserQueryService). Seed it deliberately NOT insertion-ordered
		// (anti-correlated) so the walk order pins User.CreatedAt and not the
		// insert-order of the account/user rows.
		var seededIds = new List<string>();
		var seededUserIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same CreatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var createdAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			var userId = await this._SeedTenantUserAtAsync(tenantId, createdAt);
			seededIds.Add(userId);
			seededUserIds.Add(Guid.Parse(userId));
			seededOrder.Add(createdAt);
		}

		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(CreatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await StaffUserTestHelper.SwapIdsAsync(
			this._Fixture,
			Guid.Parse(seededIds[0]),
			Guid.Parse(seededIds[2])
		);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantUserItemDto
		>(
			this._Http,
			staffToken,
			cursor => TenantUserTestHelper.GetFindUrl(
				tenantId,
				cursor: cursor,
				limit: 1,
				sortId: "created_at",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(u => u.Id).ToList();

		// The walk covers exactly our rows, each once, in order.
		var createdAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			seededIds.OrderBy(id => createdAtById[id]).ThenBy(id => Guid.Parse(id)).ToList()
		);

		// Assert the OBSERVED sort order against the real User.CreatedAt values
		// from the DB, in walk order. This pins the sort to User.CreatedAt and
		// catches a keySelector swap to another same-type field.
		var visitedSeededUserIds = visitedOrder
			.Select(Guid.Parse)
			.ToList();
		List<DateTime> observedOrder;
		{
			await using var db = this._Fixture.OpenDb();
			observedOrder = await db.Context.User
				.Where(u => u.Id.HasValue && visitedSeededUserIds.Contains(u.Id.Value))
				.OrderBy(u =>
					u.Id.HasValue ? visitedSeededUserIds.IndexOf(u.Id.Value) : -1
				)
				.Select(u => u.CreatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryIdPageWithoutOverlapOrGap() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// 3 users with distinct UserId; the walk must visit each once in
		// ascending UserId order. A keySelector swap to another same-type field
		// (e.g. User.Email) turns this assertion RED.
		var seededIds = new List<string>();
		for (var i = 0; i < 3; i++) {
			var userId = await this._SeedTenantUserAtAsync(
				tenantId,
				new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddDays(i)
			);
			seededIds.Add(userId);
		}

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantUserItemDto
		>(
			this._Http,
			staffToken,
			cursor => TenantUserTestHelper.GetFindUrl(
				tenantId,
				cursor: cursor,
				limit: 1,
				sortId: "id",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(u => u.Id).ToList();

		var expectedOrder = seededIds
			.OrderBy(id => Guid.Parse(id))
			.ToList();
		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryEmailPageWithoutOverlapOrGap() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Deterministic, anti-correlated emails: insertion order is c,b,a while
		// the lexical (sort) order is a,b,c. The walk must return them in
		// lexical order, so a keySelector swap to the id (insertion) order
		// turns this assertion RED.
		var seededIds = new List<string>();
		var seededEmails = new List<string>();
		var emails = new[] { "charlie", "alpha", "bravo" };
		for (var i = 0; i < 3; i++) {
			var email = $"{emails[i]}-walk-{Guid.NewGuid():N}@example.com";
			var userId = await this._SeedTenantUserWithEmailAsync(tenantId, email);
			seededIds.Add(userId);
			seededEmails.Add(email);
		}
		var expectedOrder = seededIds
			.Zip(seededEmails, (id, e) => (id, e))
			.OrderBy(x => x.e, StringComparer.OrdinalIgnoreCase)
			.Select(x => x.id)
			.ToList();

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantUserItemDto
		>(
			this._Http,
			staffToken,
			cursor => TenantUserTestHelper.GetFindUrl(
				tenantId,
				cursor: cursor,
				limit: 1,
				sortId: "email",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(u => u.Id).ToList();

		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryStatusPageWithoutOverlapOrGap() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// 3 users with distinct, deliberately NOT insertion-ordered Status
		// (anti-correlated with insertion). The walk must visit each once in
		// ascending Status order. A keySelector swap to another same-type field
		// (e.g. IsFullAccess) turns this assertion RED.
		// UserStatus: Suspended = 30, Active = 40.
		// The production key selector maps: User.Status==Suspended -> 2,
		// Account.Status==Suspended -> 1, else -> 0. So the seeded statuses
		// {Suspended, Active, Suspended} map to keys {2, 0, 2}.
		var statuses = new[] { UserStatus.Suspended, UserStatus.Active, UserStatus.Suspended };
		var seededIds = new List<string>();
		for (var i = 0; i < 3; i++) {
			var userId = await this._SeedTenantUserAtAsync(
				tenantId,
				new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddDays(i)
			);
			await this._SetTenantUserStatusAsync(Guid.Parse(userId), statuses[i]);
			seededIds.Add(userId);
		}

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantUserItemDto
		>(
			this._Http,
			staffToken,
			cursor => TenantUserTestHelper.GetFindUrl(
				tenantId,
				cursor: cursor,
				limit: 1,
				sortId: "status",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(u => u.Id).ToList();

		// Production orders by the key selector value ascending, then by Id ascending.
		// Key selector: User.Status==Suspended -> 2, Account.Status==Suspended -> 1, else -> 0.
		// Seeded statuses {Suspended, Active, Suspended} map to keys {2, 0, 2}.
		var expectedOrder = seededIds
			.Zip(statuses, (id, s) => (id, key: s == UserStatus.Suspended ? 2 : 0))
			.OrderBy(x => x.key)
			.ThenBy(x => Guid.Parse(x.id))
			.Select(x => x.id)
			.ToList();
		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task
	ItShouldOrderTenantUsersByFullAccess() {
		var (staffToken, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// 3 users with deliberately NOT insertion-ordered full-access state.
		// Ascending is_full_access must put the role-less user first, then the two
		// role holders ordered by Id, so a keySelector swap to another same-type
		// field (e.g. Status) turns this assertion RED.
		var fullAccessFlags = new[] { true, false, true };
		var seededIds = new List<string>();
		for (var i = 0; i < 3; i++) {
			var userId = await this._SeedTenantUserAtAsync(
				tenantId,
				new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddDays(i)
			);
			await this._SetTenantUserFullAccessAsync(
				tenantId,
				Guid.Parse(userId),
				fullAccessFlags[i]
			);
			seededIds.Add(userId);
		}

		var url = TenantUserTestHelper.GetFindUrl(
			tenantId,
			limit: 100,
			sortId: "is_full_access",
			sortOrder: "asc"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

		var visitedOrder = result.Data
			.Select(user => user.Id)
			.Where(seededIds.Contains)
			.ToList();
		var expectedOrder = seededIds
			.Zip(fullAccessFlags, (id, fullAccess) => (id, fullAccess))
			.OrderBy(x => x.fullAccess)
			.ThenBy(x => Guid.Parse(x.id))
			.Select(x => x.id)
			.ToList();
		visitedOrder.Should().Equal(expectedOrder);
	}

	private async Task<string> _SeedTenantUserWithEmailAsync(
		Guid tenantId,
		string email
	) {
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			email: email
		);
		return userId.ToString();
	}

	private Task _SetTenantUserStatusAsync(Guid userId, UserStatus status) {
		return TenantUserTestHelper.SetStatusAsync(
			this._Fixture,
			userId,
			status
		);
	}

	private Task _SetTenantUserFullAccessAsync(
		Guid tenantId,
		Guid userId,
		bool fullAccess
	) {
		return TenantUserTestHelper.SetFullAccessAsync(
			this._Fixture,
			tenantId,
			userId,
			fullAccess
		);
	}

	private async Task<string> _SeedTenantUserAtAsync(
		Guid tenantId,
		DateTime createdAt
	) {
		var userId = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			createdAt: createdAt
		);
		return userId.ToString();
	}

	// -- Response DTOs --

	private record FindResponse {
		public List<TenantUserItemDto> Data { get; init; }
			= [];
		public string? NextCursor { get; init; }
	}

	private record TenantUserItemDto {
		public string Id { get; init; } = string.Empty;
		public string UserAccountId { get; init; } = string.Empty;
		public string Email { get; init; }
			= string.Empty;
		public string? LastName { get; init; }
		public string? FirstName { get; init; }
		public string? AvatarUrl { get; init; }
		public string Status { get; init; }
			= string.Empty;
		public bool IsFullAccess { get; init; }
		public List<string> Roles { get; init; } = [];
	}
}
