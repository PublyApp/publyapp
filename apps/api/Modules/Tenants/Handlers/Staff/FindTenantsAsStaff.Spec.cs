
using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class FindTenantsAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindTenantsAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldReturnOkWithDefaultPagination() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl();
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().NotBeEmpty();
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForStaffWithoutPermission() {
		var token = await StaffUserTestHelper.CreateUnprivilegedStaffUserTokenAsync(
			this._Fixture,
			this._AuthClient,
			"no-perms-tenants"
		);

		var url = TenantTestHelper.GetFindUrl();
		var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldNotGrantPermissionsFromSoftDeletedRoleAssignments() {
		var (staffToken, staffUserId) = await StaffUserTestHelper.CreateUnprivilegedStaffUserAsync(
			this._Fixture,
			this._AuthClient,
			"no-perms-tenants"
		);
		var adminToken = await this._AuthClient.LoginAsStaffAdminAsync();

		var roleId = await this._CreateStaffRoleAsync(
			adminToken,
			permissions: [AppPermissions.Staff.Tenants.LIST.Key]
		);

		await this._UpdateStaffUserRolesAsync(
			adminToken,
			staffUserId.ToString(),
			roleIds: [roleId]
		);

		var url = TenantTestHelper.GetFindUrl();

		// With the role assigned, access should be granted.
		using (var okRequest = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(staffToken)) {
			using var okResponse = await this._Http.SendAsync(okRequest);
			okResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		}

		// Unassign: Update endpoint soft-deletes the join rows.
		await this._UpdateStaffUserRolesAsync(
			adminToken,
			staffUserId.ToString(),
			roleIds: []
		);

		// Access must be revoked immediately (no stale permission from soft-deleted links).
		using var forbiddenRequest = new HttpRequestMessage(HttpMethod.Get, url)
			.WithSessionToken(staffToken);
		using var forbiddenResponse = await this._Http.SendAsync(forbiddenRequest);
		forbiddenResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnNextCursorWhenMoreResultsExist() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl(
			limit: 2,
			sortId: "name",
			sortOrder: "asc"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Count.Should().Be(2);
		result.NextCursor.Should()
			.NotBeNullOrEmpty();
	}

	[Fact]
	public async Task
	ItShouldReturnSecondPageWhenCursorProvided() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url1 = TenantTestHelper.GetFindUrl(
			limit: 2,
			sortId: "name",
			sortOrder: "asc"
		);
		var request1 = new HttpRequestMessage(
			HttpMethod.Get, url1
		).WithSessionToken(token);

		using var response1 =
			await this._Http.SendAsync(request1);
		response1.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var page1 = await response1.Content
			.ReadFromJsonAsync<FindResponse>();
		page1.Should().NotBeNull();
		Assert.NotNull(page1);
		page1.NextCursor.Should()
					.NotBeNullOrEmpty();
		page1.Data.Count.Should().Be(2);

		var url2 = TenantTestHelper.GetFindUrl(
			cursor: page1.NextCursor,
			limit: 2,
			sortId: "name",
			sortOrder: "asc"
		);
		var request2 = new HttpRequestMessage(
			HttpMethod.Get, url2
		).WithSessionToken(token);

		using var response2 =
			await this._Http.SendAsync(request2);
		response2.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var page2 = await response2.Content
			.ReadFromJsonAsync<FindResponse>();
		page2.Should().NotBeNull();
		Assert.NotNull(page2);
		page2.Data.Should().NotBeEmpty();

		var page1Ids = page1.Data.Select(t => t.Id).ToHashSet();
		page2.Data.Should().OnlyContain(
			t => !page1Ids.Contains(t.Id)
		);
	}

	[Theory]
	[InlineData("not-a-guid", null)]
	[InlineData("11111111-1111-1111-1111-111111111111", null)]
	[InlineData(null, "not-a-sort-field")]
	public async Task
	ItShouldReturnBadRequestForInvalidCursorOrSort(
		string? cursor,
		string? sortId
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl(
			cursor: cursor,
			sortId: sortId
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		var problem = await response.Content
			.ReadFromJsonAsync<AppProblemDetails>();
		problem.Should().NotBeNull();
	}

	[Fact]
	public async Task
	ItShouldReturn422ForInvalidStatusToken() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl(
			status: "active,wat"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldFilterBySearchQuery() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl(
			q: "acme"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().Contain(
					t => t.Name == SeedConstants.Tenants.AcmeName
				);
	}

	[Fact]
	public async Task
	ItShouldMatchByCodePrefix() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// Acme tenant code is "acme-corp" while its name does not contain "acme-",
		// so this exercises prefix search on code (not substring).
		var url = TenantTestHelper.GetFindUrl(
			q: "acme-"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().Contain(
					t => t.Name == SeedConstants.Tenants.AcmeName
				);
	}

	[Theory]
	[InlineData("%", "Has%Percent", "NoPercentAtAll", "")]
	[InlineData("_", "Has_Underscore", "NoUnderscoreHere", "d")]
	[InlineData("\\", "Has\\Backslash", "NoBackslashHere", "c")]
	public async Task
	ItShouldTreatABareWildcardSearchAsALiteralCharacter(
		string wildcard,
		string matchingPrefix,
		string nonMatchingPrefix,
		string nonMatchingCodePrefix
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];

		_ = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"{matchingPrefix}{marker}"
		);
		_ = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"{nonMatchingPrefix}{marker}",
			code: $"{nonMatchingCodePrefix}{Guid.NewGuid().ToString("N")[..9]}"
		);

		var url = TenantTestHelper.GetFindUrl(
			q: Uri.EscapeDataString(wildcard),
			limit: 100
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);

		// If the wildcard character were interpolated unescaped into the
		// ILIKE pattern, it would match every row. Escaped, only the tenant
		// whose name literally contains it may match.
		result.Data.Should().Contain(t => t.Name == $"{matchingPrefix}{marker}");
		result.Data.Should().NotContain(t => t.Name == $"{nonMatchingPrefix}{marker}");
	}

	[Fact]
	public async Task
	ItShouldExcludeSoftDeletedUsersFromUsersCountInTenantsListAggregate() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];
		var tenantName = $"Tenant List Soft Deleted User {marker}";
		var tenantId = await this._SeedTenantWithSoftDeletedUserForFindAsync(tenantName);

		var url = TenantTestHelper.GetFindUrl(q: tenantName);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);

		var match = result.Data.Should().ContainSingle(
			t => t.Id == tenantId
		).Subject;
		match.UsersCount.Should().Be(2);
	}

	[Fact]
	public async Task
	ItShouldFilterByMultipleStatuses() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				this._Http,
				token,
				SeedConstants.Tenants.AcmeName
			);

		using var suspendResponse =
			await TenantTestHelper.SuspendTenantAsync(
				this._Http,
				token,
				tenantId
			);
		suspendResponse.EnsureSuccessStatusCode();

		try {
			var url = TenantTestHelper.GetFindUrl(
				status: "active,suspended"
			);
			var result = await this._Http.GetOkAsync<FindResponse>(url, token);
			result.Data.Should().Contain(
							t => t.Status == "Suspended"
						);
			result.Data.Should().Contain(
				t => t.Status == "Active"
			);
		} finally {
			try {
				using var cleanup =
					await TenantTestHelper
						.ReactivateTenantAsync(
							this._Http, token, tenantId
						);
			} catch {
				// Ignore — cleanup best-effort
			}
		}
	}
	private async Task<Guid> _SeedTenantWithSoftDeletedUserForFindAsync(
		string tenantName
	) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, tenantName);

		_ = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			fullAccess: true
		);
		_ = await TenantUserTestHelper.SeedTenantUserAsync(this._Fixture, tenantId);
		_ = await TenantUserTestHelper.SeedTenantUserAsync(
			this._Fixture,
			tenantId,
			isDeleted: true
		);

		return tenantId;
	}

	private static string _GetCreateRoleUrl() {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForStaff.Root,
			Routes.Roles.ForStaff.Create
		);
	}

	private static string _GetUpdateUserRolesUrl(string userId) {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Users.ForStaff.Root,
			Routes.Users.ForStaff.Roles.UpdateFn(userId)
		);
	}

	private async Task<string> _CreateStaffRoleAsync(
		string staffToken,
		string[] permissions
	) {
		var url = FindTenantsAsStaffSpec._GetCreateRoleUrl();
		var name = "TenantsPerms " + Guid.NewGuid().ToString("N")[..8];

		using var request = new HttpRequestMessage(HttpMethod.Post, url)
			.WithSessionToken(staffToken);

		request.Content = JsonContent.Create(new {
			name,
			description = "Role created by FindTenantsAsStaffSpec",
			permissions,
			emails = Array.Empty<string>(),
		});

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Created);

		var created =
			await response.Content.ReadFromJsonAsync<StaffRoleCreatedResponse>();
		created.Should().NotBeNull();
		Assert.NotNull(created);
		return created.RoleId.ToString();
	}

	private async Task _UpdateStaffUserRolesAsync(
		string adminToken,
		string userId,
		string[] roleIds
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Put,
			FindTenantsAsStaffSpec._GetUpdateUserRolesUrl(userId)
		).WithSessionToken(adminToken);

		request.Content = JsonContent.Create(new { roleIds });

		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldAcceptAnUppercaseSortId() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = TenantTestHelper.GetFindUrl(
			limit: 5,
			sortId: "NAME",
			sortOrder: "ASC"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		// The handler dictionary resolves keys case-insensitively; an
		// ordinal-sensitive lookup would turn this into a 400.
		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryCreatedAtPageWithoutOverlapOrGap() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 tenants with distinct, deliberately NOT insertion-ordered CreatedAt
		// (anti-correlated). The walk must visit each once in ascending
		// CreatedAt order, not insertion order, so a keySelector swap to
		// another same-type field turns this assertion RED.
		var baseDate = new DateTime(
			2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
		);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same CreatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var createdAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			var userId = await TenantTestHelper.SeedTenantAsync(
				this._Fixture,
				$"Tenant Walk {Guid.NewGuid():N}",
				createdAt: createdAt
			);
			seededIds.Add(userId);
			seededOrder.Add(createdAt);
		}

		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(CreatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await TenantTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantListItem
		>(
			this._Http,
			token,
			cursor => TenantTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "created_at",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(t => t.Id).ToList();

		// The walk covers exactly our rows, each once, in order.
		var createdAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			seededIds.OrderBy(id => createdAtById[id]).ThenBy(id => id).ToList()
		);

		// Assert the OBSERVED sort order against the real Tenant.CreatedAt
		// values from the DB, in walk order. The item does not expose
		// CreatedAt, so resolve it by Id on Tenant.
		List<DateTime> observedOrder;
		{
			await using var db = this._Fixture.OpenDb();
			observedOrder = await db.Context.Tenant
				.Where(t => t.Id.HasValue && visitedOrder.Contains(t.Id.Value))
				.OrderBy(t => t.Id.HasValue ? visitedOrder.IndexOf(t.Id.Value) : -1)
				.Select(t => t.CreatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryUpdatedAtPageWithoutOverlapOrGap() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// The audit interceptor stamps UpdatedAt = now on every Modified save, so the
		// only way to control it is a direct UPDATE that bypasses the interceptor.
		// 3 tenants with UpdatedAt deliberately NOT insertion-ordered (anti-correlated).
		// The walk must visit each once in ascending UpdatedAt order; a keySelector swap
		// to CreatedAt (stamped at insertion) turns this assertion RED.
		var baseDate = new DateTime(
			2026, 1, 1, 0, 0, 0, DateTimeKind.Utc
		);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same UpdatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var updatedAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			var id = await TenantTestHelper.SeedTenantAsync(
				this._Fixture,
				$"Tenant Walk {Guid.NewGuid():N}",
				createdAt: baseDate
			); // CreatedAt irrelevant for this test
			await TenantTestHelper.SetUpdatedAtAsync(this._Fixture, id, updatedAt);
			seededIds.Add(id);
			seededOrder.Add(updatedAt);
		}


		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(UpdatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await TenantTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);
		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantListItem
		>(
			this._Http,
			token,
			cursor => TenantTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "updated_at",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(t => t.Id).ToList();

		// The walk covers exactly our rows, each once, in order.
		var updatedAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			seededIds.OrderBy(id => updatedAtById[id]).ThenBy(id => id).ToList()
		);

		// Assert the OBSERVED sort order against the real Tenant.UpdatedAt values
		// from the DB, in walk order. The response does not expose UpdatedAt,
		// so resolve it by Id on Tenant.
		List<DateTime> observedOrder;
		{
			await using var db = this._Fixture.OpenDb();
			observedOrder = await db.Context.Tenant
				.Where(t => t.Id.HasValue && visitedOrder.Contains(t.Id.Value))
				.OrderBy(t => t.Id.HasValue ? visitedOrder.IndexOf(t.Id.Value) : -1)
				.Select(t => t.UpdatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryNamePageWithoutOverlapOrGap() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 tenants with distinct, deliberately NOT insertion-ordered Names
		// (anti-correlated with insertion). The walk must visit each once in
		// ascending Name order, not insertion order, so a keySelector swap to
		// Code (a sibling string column with a deliberately inverse ordering)
		// turns this assertion RED.
		var seededNames = new List<string>();
		var seededIds = new List<Guid>();
		var seededCodes = new List<string>();
		// Two rows share the same Name (i=0 and i=2), one has a
		// different value (i=1). The tiebreaker (Id ascending) must
		// determine the order of the two equal-key rows.
		var letters = new[] { 'a', 'b', 'a' };
		var codePrefixes = new[] { "zcode", "acode", "mcode" };
		for (var i = 0; i < 3; i++) {
			var name = $"Walk Name {letters[i]}-{Guid.NewGuid():N}";
			var code = $"{codePrefixes[i]}-{Guid.NewGuid():N}"[..10];
			seededNames.Add(name);
			seededCodes.Add(code);
			var id = await TenantTestHelper.SeedTenantAsync(this._Fixture, name, code: code);
			seededIds.Add(id);
		}
		var expectedOrder = seededIds
			.Zip(seededNames, (id, n) => (id, n))
			.OrderBy(x => x.n)
			.ThenBy(x => x.id)
			.Select(x => x.id)
			.ToList();

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantListItem
		>(
			this._Http,
			token,
			cursor => TenantTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "name",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(t => t.Id).ToList();

		// The walk covers exactly our rows, each once.
		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task
	ItShouldWalkEveryStatusPageWithoutOverlapOrGap() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 tenants with distinct, deliberately NOT insertion-ordered Status
		// (anti-correlated with insertion). The walk must visit each once in
		// ascending Status order. A keySelector swap to Name (string, different
		// distribution) turns this assertion RED.
		// Two rows share the same Status (i=0 and i=2 are both Suspended),
		// one has a different value (i=1 is Active). The tiebreaker
		// (Id ascending) must determine the order of the two equal-key rows.
		var statuses = new[]
		{
			TenantStatus.Suspended,
			TenantStatus.Active,
			TenantStatus.Suspended,
		};
		var seededIds = new List<Guid>();
		for (var i = 0; i < 3; i++) {
			var id = await TenantTestHelper.SeedTenantAsync(
				this._Fixture,
				$"Tenant Status Walk {Guid.NewGuid():N}",
				status: statuses[i]
			);
			seededIds.Add(id);
		}

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			TenantListItem
		>(
			this._Http,
			token,
			cursor => TenantTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "status",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = items.Select(t => t.Id).ToList();

		// The walk covers exactly our rows, each once.
		var expectedOrder = seededIds
			.Zip(statuses, (id, s) => (id, s))
			.OrderBy(x => x.s)
			.ThenBy(x => x.id)
			.Select(x => x.id)
			.ToList();
		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task ItShouldReturnWholeFilteredCollectionCounts() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"counts-tenant-{Guid.NewGuid():N}";
		_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-active",
			status: TenantStatus.Active
		);
		_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-pending",
			status: TenantStatus.Pending
		);

		var url = TenantTestHelper.GetFindUrl(q: marker, limit: 1);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);

		// limit=1 proves the counters cover the filtered collection.
		result.Data.Should().HaveCount(1);
		result.TotalCount.Should().Be(2);
		result.Counts.Total.Should().Be(2);
		result.Counts.Active.Should().Be(1);
		result.Counts.Pending.Should().Be(1);
		result.Counts.Suspended.Should().Be(0);
	}

	[Fact]
	public async Task ItShouldReturnTheIdentifierLanguageAndPendingInvitations() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"ident-tenant-{Guid.NewGuid():N}";
		var frenchCode = $"fr-{Guid.NewGuid():N}"[..12];
		var frenchId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-fr",
			status: TenantStatus.Active,
			code: frenchCode,
			defaultLocale: "fr"
		);
		var englishId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-en",
			status: TenantStatus.Active,
			defaultLocale: "en"
		);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture,
			frenchId,
			expiresAt: DateTime.UtcNow.AddDays(3)
		);
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture,
			frenchId,
			expiresAt: DateTime.UtcNow.AddDays(30)
		);
		// Pending but already expired: not pending any more (#2355).
		await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture,
			frenchId,
			expiresAt: DateTime.UtcNow.AddDays(-1)
		);

		var url = TenantTestHelper.GetFindUrl(q: marker, limit: 100);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);

		// The slug reaches the « Identifiant » column, and the language the
		// « Langues » panel filter needs reaches the row.
		var frenchRow = result.Data.Should()
			.ContainSingle(row => row.Id == frenchId)
			.Subject;
		frenchRow.Code.Should().Be(frenchCode);
		frenchRow.DefaultLocale.Should().Be("fr");
		result.Data.Should()
			.ContainSingle(row => row.Id == englishId && row.DefaultLocale == "en");

		// Language facets are whole-collection counts, not the page's sums.
		result.Counts.ByLocale.Should().Contain(facet =>
			facet.Locale == "fr" && facet.Count >= 1
		);
		result.Counts.ByLocale.Should().Contain(facet =>
			facet.Locale == "en" && facet.Count >= 1
		);

		// Two pending invitations for one organisation, one expiring within seven
		// days; the expired one is not counted.
		result.Counts.PendingInvitations.Should().Be(2);
		result.Counts.PendingInvitationTenants.Should().Be(1);
		result.Counts.ExpiringInvitations.Should().Be(1);
	}

	[Fact]
	public async Task
	ItShouldFlagTenantsAlreadyLinkedToTheNamedUser() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var acmeTenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			this._Http,
			staffToken,
			SeedConstants.Tenants.AcmeName
		);
		var userId = await this._SeedUserLinkedToTenantAsync(acmeTenantId);

		var linkedUrl = TenantTestHelper.GetFindUrl(
			limit: 50,
			sortId: "name",
			sortOrder: "asc",
			linkedUserId: userId
		);
		var linked = await this._Http.GetOkAsync<FindResponse>(linkedUrl, staffToken);
		linked.Data.Should().ContainSingle(t => t.Id == acmeTenantId)
			.Which.IsLinkedToUser.Should().BeTrue();
		linked.Data.Where(t => t.Id != acmeTenantId)
			.Should().OnlyContain(t => t.IsLinkedToUser == false);

		var plain = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(limit: 50),
			staffToken
		);
		plain.Data.Should().OnlyContain(t => t.IsLinkedToUser == null);
	}

	[Fact]
	public async Task
	ItShouldNotFlagASoftDeletedMembership() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var acmeTenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			this._Http,
			staffToken,
			SeedConstants.Tenants.AcmeName
		);
		var userId = await this._SeedUserLinkedToTenantAsync(acmeTenantId, isDeleted: true);

		var url = TenantTestHelper.GetFindUrl(
			limit: 50,
			sortId: "name",
			sortOrder: "asc",
			linkedUserId: userId
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Should().ContainSingle(t => t.Id == acmeTenantId)
			.Which.IsLinkedToUser.Should().BeFalse();
	}

	[Fact]
	public async Task
	ItShouldRefuseLinkedUserIdWithoutTheUsersPermission() {
		var (staffToken, staffUserId) = await StaffUserTestHelper.CreateUnprivilegedStaffUserAsync(
			this._Fixture,
			this._AuthClient,
			"tenants-list-only"
		);
		var adminToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var roleId = await this._CreateStaffRoleAsync(
			adminToken,
			permissions: [AppPermissions.Staff.Tenants.LIST.Key]
		);
		await this._UpdateStaffUserRolesAsync(adminToken, staffUserId.ToString(), roleIds: [roleId]);

		var url = TenantTestHelper.GetFindUrl(linkedUserId: Guid.NewGuid());
		using var request = new HttpRequestMessage(HttpMethod.Get, url).WithSessionToken(staffToken);
		using var response = await this._Http.SendAsync(request);
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);

		// The plain list stays allowed for the same role.
		using var plainRequest = new HttpRequestMessage(HttpMethod.Get, TenantTestHelper.GetFindUrl())
			.WithSessionToken(staffToken);
		using var plainResponse = await this._Http.SendAsync(plainRequest);
		plainResponse.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldFlagMembershipsWhenTheStaffRoleHoldsTheUsersPermission() {
		var (staffToken, staffUserId) = await StaffUserTestHelper.CreateUnprivilegedStaffUserAsync(
			this._Fixture,
			this._AuthClient,
			"tenants-list-and-users"
		);
		var adminToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var roleId = await this._CreateStaffRoleAsync(
			adminToken,
			permissions: [
				AppPermissions.Staff.Tenants.LIST.Key,
				AppPermissions.Staff.Users.GET_FOR_TENANT.Key,
			]
		);
		await this._UpdateStaffUserRolesAsync(adminToken, staffUserId.ToString(), roleIds: [roleId]);
		var acmeTenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			this._Http,
			adminToken,
			SeedConstants.Tenants.AcmeName
		);
		var userId = await this._SeedUserLinkedToTenantAsync(acmeTenantId);

		var url = TenantTestHelper.GetFindUrl(
			limit: 50,
			sortId: "name",
			sortOrder: "asc",
			linkedUserId: userId
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, staffToken);
		result.Data.Should().ContainSingle(t => t.Id == acmeTenantId)
			.Which.IsLinkedToUser.Should().BeTrue();
	}

	[Fact]
	public async Task ItShouldHideArchivedTenantsUnlessIncludeDeletedIsTrue() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"archived-hidden-{Guid.NewGuid():N}";
		var archivedId = await this._SeedArchivedTenantAsync(marker);

		var hidden = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker),
			token
		);
		var hiddenExplicit = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, includeDeleted: "false"),
			token
		);

		hidden.Data.Should().BeEmpty();
		hiddenExplicit.Data.Should().BeEmpty();
		archivedId.Should().NotBeEmpty();
	}

	[Fact]
	public async Task ItShouldListArchivedTenantsWithDeletedAtWhenIncludeDeletedIsTrue() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"archived-shown-{Guid.NewGuid():N}";
		var archivedId = await this._SeedArchivedTenantAsync(marker);
		_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-live");

		var result = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, includeDeleted: "true"),
			token
		);

		result.Data.Should().HaveCount(2);
		result.Data.Should().ContainSingle(t => t.DeletedAt != null)
			.Which.Id.Should().Be(archivedId);
		result.Data.Should().ContainSingle(t => t.DeletedAt == null);
	}

	[Fact]
	public async Task ItShouldRejectANonBooleanIncludeDeleted() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantTestHelper.GetFindUrl(includeDeleted: "maybe")
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldListOnlyArchivedTenantsWhenStatusIsArchived() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"archived-only-{Guid.NewGuid():N}";
		for (var i = 0; i < 4; i++) {
			_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-live-{i}");
		}
		var archivedId = await this._SeedArchivedTenantAsync($"{marker}-gone");

		var result = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, status: "archived", limit: 2),
			token
		);

		result.Data.Should().ContainSingle().Which.Id.Should().Be(archivedId);
		result.NextCursor.Should().BeNull();
		result.PanelCounts.Status.Archived.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldKeepStatCardsAndPanelCountsLiveOnlyAndCountArchivedApart() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"archived-counts-{Guid.NewGuid():N}";
		_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-live",
			status: TenantStatus.Suspended
		);
		_ = await this._SeedArchivedTenantAsync($"{marker}-gone");

		var plain = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker), token
		);
		var withArchived = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, includeDeleted: "true"), token
		);
		var onlyArchived = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, status: "archived"), token
		);

		plain.Counts.Suspended.Should().Be(1);
		withArchived.Counts.Suspended.Should().Be(1);
		onlyArchived.Counts.Suspended.Should().Be(1);
		withArchived.Counts.Total.Should().Be(plain.Counts.Total);
		plain.PanelCounts.Status.Suspended.Should().Be(1);
		plain.PanelCounts.Status.Archived.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldUnionLiveStatusesWithArchivedWhenBothAreAsked() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"archived-union-{Guid.NewGuid():N}";
		_ = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-active");
		var suspendedId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"{marker}-susp",
			status: TenantStatus.Suspended
		);
		var archivedId = await this._SeedArchivedTenantAsync($"{marker}-gone");

		var result = await this._Http.GetOkAsync<FindResponse>(
			TenantTestHelper.GetFindUrl(q: marker, status: "suspended,archived"), token
		);

		result.Data.Select(t => t.Id).Should().BeEquivalentTo([suspendedId, archivedId]);
	}

	[Fact]
	public async Task ItShouldKeepTheDefaultListPredicateAPlainNotDeletedFilter() {
		await using var db = this._Fixture.OpenDb();

		var sql = db.Context.Tenant
			.Where(TenantAsStaffService.ListPredicate(TenantArchiveScope.Live, null))
			.ToQueryString();

		// No captured flag: the partial indexes on NOT is_deleted stay usable.
		sql.Should().NotContain("@");
		sql.Should().Contain("is_deleted");
	}

	private async Task<Guid> _SeedArchivedTenantAsync(string name) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			name,
			status: TenantStatus.Suspended
		);
		await using var db = this._Fixture.OpenDb();
		var tenant = await db.Context.Tenant.Where(t => t.Id == tenantId).FirstAsync();
		tenant.IsDeleted = true;
		tenant.DeletedAt = DateTime.UtcNow;
		await db.Context.SaveChangesAsync();
		return tenantId;
	}

	private async Task<Guid> _SeedUserLinkedToTenantAsync(Guid tenantId, bool isDeleted = false) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"linked-flag-{Guid.NewGuid():N}@example.com",
			Password = "unused",
			FirstName = "Linked",
			LastName = "Flag",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		await db.Context.User.AddAsync(user);
		await db.Context.SaveChangesAsync();
		var userId = user.GetRequiredId();
		var account = UserAccount.CreateTenantAccount(userId, tenantId);
		account.IsDeleted = isDeleted;
		await db.Context.UserAccount.AddAsync(account);
		await db.Context.SaveChangesAsync();
		return userId;
	}

	private record StaffRoleCreatedResponse {
		public Guid RoleId { get; init; }
	}

	private record FindResponse {
		public List<TenantListItem> Data { get; init; } = [];
		public string? NextCursor { get; init; }
		public int TotalCount { get; init; }
		public TenantCountsDto Counts { get; init; } = new();
		public PanelCountsDto PanelCounts { get; init; } = new();
	}

	private record TenantCountsDto {
		public int Total { get; init; }
		public int PendingInvitations { get; init; }
		public int PendingInvitationTenants { get; init; }
		public int ExpiringInvitations { get; init; }
		public List<TenantLocaleCountDto> ByLocale { get; init; } = [];
		public int Active { get; init; }
		public int Pending { get; init; }
		public int Suspended { get; init; }
		public int Members { get; init; }
		public int Seats { get; init; }
		public int Projects { get; init; }
		public int AlmostFull { get; init; }
		public int Full { get; init; }
		public int ActiveThisWeek { get; init; }
	}

	private record PanelCountsDto {
		public StatusPanelCountsDto Status { get; init; } = new();
	}

	private record StatusPanelCountsDto {
		public int Suspended { get; init; }
		public int Archived { get; init; }
	}

	private record TenantLocaleCountDto {
		public string Locale { get; init; } = string.Empty;
		public int Count { get; init; }
	}

	private record TenantListItem {
		public Guid Id { get; init; }
		public string Name { get; init; } = string.Empty;
		public string Code { get; init; } = string.Empty;
		public string? DefaultLocale { get; init; }
		public int UsersCount { get; init; }
		public bool? IsLinkedToUser { get; init; }
		public DateTime? DeletedAt { get; init; }
		public string Status { get; init; } = string.Empty;
	}
}
