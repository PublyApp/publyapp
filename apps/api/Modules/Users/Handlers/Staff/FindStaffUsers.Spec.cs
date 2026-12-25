using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class FindStaffUserSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindStaffUserSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWithoutSession() {
		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 20)
		);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForNonStaffUser() {
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 20)
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForStaffWithoutPermission() {
		var token = await this._AuthClient.LoginAsync(
			TestConstants.StaffUserEmail,
			TestConstants.SeedPassword
		);

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 20)
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldFilterStaffUsersBySearchQuery() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var alphaEmail = $"alpha.staff-{Guid.NewGuid():N}@example.com";
		var betaEmail = $"beta.staff-{Guid.NewGuid():N}@example.com";
		_ = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, alphaEmail);
		_ = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, betaEmail);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 20, q: "alpha"),
			token
		);
		result.Data.Should().Contain(user =>
					string.Equals(user.Email, alphaEmail, StringComparison.OrdinalIgnoreCase)
				);
		result.Data.Should().NotContain(user =>
			string.Equals(user.Email, betaEmail, StringComparison.OrdinalIgnoreCase)
		);
	}

	[Fact]
	public async Task ItShouldTreatABarePercentSearchAsALiteralCharacterNotAWildcard() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = Guid.NewGuid().ToString("N")[..8];

		var withPercentId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"has-percent-{marker}@example.com",
			firstName: $"Has%Percent{marker}",
			lastName: "Staff"
		);
		var withoutPercentId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"no-percent-{marker}@example.com",
			firstName: $"NoPercentAtAll{marker}",
			lastName: "Staff"
		);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 100, q: "%"),
			token
		);

		// If '%' were interpolated unescaped into the ILIKE pattern, "%%%"
		// collapses to a bare wildcard matching every row. Escaped, only the
		// user whose name literally contains '%' may match.
		result.Data.Should().Contain(user => user.Id == withPercentId);
		result.Data.Should().NotContain(user => user.Id == withoutPercentId);
	}

	[Fact]
	public async Task ItShouldFilterStaffUsersByStatusQuery() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var activeId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"active-{Guid.NewGuid():N}@example.com"
		);
		var suspendedId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"suspended-{Guid.NewGuid():N}@example.com"
		);

		await StaffUserTestHelper.SetStatusAsync(this._Fixture, activeId, UserStatus.Active);
		await StaffUserTestHelper.SetStatusAsync(this._Fixture, suspendedId, UserStatus.Suspended);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 50, status: "suspended"),
			token
		);
		result.Data.Should().ContainSingle(user => user.Id == suspendedId);
		result.Data.Should().NotContain(user => user.Id == activeId);
	}

	[Theory]
	[InlineData("pending")]
	[InlineData("banned")]
	[InlineData("inactive")]
	[InlineData("Suspended")]
	public async Task ItShouldReturnValidationProblemWhenStatusFilterIsInvalid(
		string status
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(status: status),
			token
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);

		await response.ShouldHaveValidationErrorAsync("status");
	}

	[Fact]
	public async Task ItShouldReturn422WhenTheTimeZoneIsTooLong() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(timeZone: new string('x', 65)),
			token
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);

		await response.ShouldHaveValidationErrorAsync("time_zone");
	}

	[Fact]
	public async Task ItShouldKeepTheListWorkingWhenTheTimeZoneIsUnknown() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 1, timeZone: "Mars/Olympus"),
			token
		);

		result.Counts.Total.Should().BeGreaterThan(0);
	}

	[Fact]
	public async Task ItShouldCountConnectedTodayInTheZoneSentByTheViewer() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		// Pacific/Kiritimati is UTC+14 with no daylight saving: its day never
		// starts at UTC midnight. Sign in halfway between the two day starts:
		// inside exactly one of the two days.
		var now = DateTime.UtcNow;
		var utcStart = now.Date;
		var zoneStart = now.AddHours(14).Date.AddHours(-14);
		var signedInAt = utcStart + ((zoneStart - utcStart) / 2);
		var marker = $"zone-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}@example.com", firstName: marker
		);
		using (var scope = this._Fixture.Factory.Services.CreateScope()) {
			var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			_ = await dbContext.User
				.Where(user => user.Id == userId)
				.ExecuteUpdateAsync(setters => setters.SetProperty(
					user => user.LastSignInAt, DateTime.SpecifyKind(signedInAt, DateTimeKind.Utc)
				));
		}

		var inZone = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(q: marker, timeZone: "Pacific/Kiritimati"),
			token
		);
		var inUtc = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(q: marker),
			token
		);

		// Zone day starts after UTC midnight => counted by UTC only, else by the zone only.
		inZone.Counts.ConnectedToday.Should().Be(zoneStart < utcStart ? 1 : 0);
		inUtc.Counts.ConnectedToday.Should().Be(zoneStart < utcStart ? 0 : 1);
	}

	[Fact]
	public async Task ItShouldAcceptAKnownTimeZoneAndKeepWorkingWithoutOne() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var withZone = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 1, timeZone: "Indian/Antananarivo"),
			token
		);
		var withoutZone = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 1),
			token
		);

		withZone.Counts.Total.Should().Be(withoutZone.Counts.Total);
	}

	[Theory]
	[InlineData("active,,suspended")]
	[InlineData(",active")]
	[InlineData("active, ,suspended")]
	public async Task ItShouldReturnValidationProblemWhenStatusCsvHasAnEmptyToken(
		string status
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(status: status),
			token
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);

		await response.ShouldHaveValidationErrorAsync("status");
	}

	[Fact]
	public async Task ItShouldReturnNextCursorWhenMoreStaffUsersExist() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		for (var i = 0; i < 3; i++) {
			_ = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"cursor-{i}-{Guid.NewGuid():N}@example.com"
			);
			await Task.Delay(25);
		}

		var firstRequest = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 1, sortId: "created_at", sortOrder: "desc")
		).WithSessionToken(token);

		using var firstResponse = await this._Http.SendAsync(firstRequest);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var firstResult = await firstResponse.Content.ReadFromJsonAsync<FindResponse>();
		firstResult.Should().NotBeNull();
		Assert.NotNull(firstResult);
		firstResult.Data.Should().HaveCount(1);
		firstResult.NextCursor.Should().NotBeNullOrWhiteSpace();

		var secondRequest = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(
				cursor: firstResult.NextCursor,
				limit: 1,
				sortId: "created_at",
				sortOrder: "desc"
			)
		).WithSessionToken(token);

		using var secondResponse = await this._Http.SendAsync(secondRequest);

		secondResponse.StatusCode.Should().Be(HttpStatusCode.OK);

		var secondResult = await secondResponse.Content.ReadFromJsonAsync<FindResponse>();
		secondResult.Should().NotBeNull();
		Assert.NotNull(secondResult);
		secondResult.Data.Should().HaveCount(1);
		secondResult.Data.Select(user => user.Email).Should()
			.NotIntersectWith(firstResult.Data.Select(user => user.Email));
	}

	[Theory]
	[InlineData("not_real", null)]
	[InlineData(null, "not-a-guid")]
	[InlineData(null, "11111111-1111-1111-1111-111111111111")]
	public async Task ItShouldReturnBadRequestWhenQueryIsInvalid(
		string? sortId,
		string? cursor
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(sortId: sortId, cursor: cursor)
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

		var problem = await FindStaffUserSpec._ReadProblemAsync(response);
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.Status.Should().Be((int)HttpStatusCode.BadRequest);
		problem.TranslationKey.Should().NotBeNullOrWhiteSpace();
	}

	[Fact]
	public async Task ItShouldKeepSuspendedStaffUsersVisibleInDefaultList() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var email = $"suspended-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email);

		await StaffUserTestHelper.SetStatusAsync(this._Fixture, userId, UserStatus.Suspended);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 50),
			token
		);
		result.Data.Should().Contain(user =>
					string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)
					&& user.Status == "Suspended"
				);
	}

	[Fact]
	public async Task ItShouldExcludeDeletedUsersAndAccountsFromDefaultList() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var deletedUserEmail = $"deleted-user-{Guid.NewGuid():N}@example.com";
		var deletedAccountEmail = $"deleted-account-{Guid.NewGuid():N}@example.com";
		var deletedUserId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			deletedUserEmail
		);
		var deletedAccountId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			deletedAccountEmail
		);

		await this._SetStaffUserDeletedStateAsync(deletedUserId, deleteUser: true);
		await this._SetStaffUserDeletedStateAsync(deletedAccountId, deleteAccount: true);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 50),
			token
		);
		result.Data.Should().NotContain(user =>
					string.Equals(user.Email, deletedUserEmail, StringComparison.OrdinalIgnoreCase)
				);
		result.Data.Should().NotContain(user =>
			string.Equals(user.Email, deletedAccountEmail, StringComparison.OrdinalIgnoreCase)
		);
	}

	[Theory]
	[InlineData(101)]
	[InlineData(1_000_000)]
	public async Task ItShouldReturn422WhenLimitExceedsTheMaximum(int limit) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: limit)
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);

		await response.ShouldHaveValidationErrorAsync("limit");
	}

	[Fact]
	public async Task ItShouldReturnOkWhenLimitEqualsTheMaximum() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 100)
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldWalkEveryEmailPageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// Deterministic, anti-correlated emails: insertion order is c,b,a while
		// the lexical (sort) order is a,b,c. The walk must return them in
		// lexical order, so a keySelector swap to the id (insertion) order
		// turns this assertion RED.
		const int total = 3;
		var emails = new List<string>();
		for (var i = 0; i < total; i++) {
			emails.Add($"email-walk-{(char)('a' + (2 - i))}-{Guid.NewGuid():N}@example.com");
			_ = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, emails[^1]);
		}
		emails.Sort(StringComparer.OrdinalIgnoreCase);

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "email",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);

		var visitedEmails = users
			.Select(user => user.Email)
			.ToList();

		// The walk covers the whole list (seeded template users included):
		// no row may repeat, and our three rows must come out once each,
		// in keyset order relative to each other.
		visitedEmails.Should().OnlyHaveUniqueItems();
		visitedEmails.Where(emails.Contains).Should().Equal(emails);
	}

	[Fact]
	public async Task ItShouldWalkEveryCreatedAtPageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 staff users with distinct, deliberately NOT insertion-ordered
		// CreatedAt (anti-correlated). The walk must visit each once in
		// ascending CreatedAt order, not insertion order, so a
		// keySelector swap to another same-type field (e.g. UpdatedAt)
		// turns this assertion RED.
		var baseDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same CreatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var createdAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"created-at-walk-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetCreatedAtAsync(this._Fixture, userId, createdAt);
			seededIds.Add(userId);
			seededOrder.Add(createdAt);
		}

		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(CreatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await StaffUserTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "created_at",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = users.Select(u => u.Id).ToList();

		// The walk covers exactly our rows, each once, in CreatedAt order.
		var createdAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			seededIds.OrderBy(id => createdAtById[id]).ThenBy(id => id).ToList()
		);

		// Assert the OBSERVED CreatedAt order from the DB, in walk order,
		// pins the sort to User.CreatedAt (not UpdatedAt/insertion order).
		var visitedSeededUserIds = visitedOrder.ToList();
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
	public async Task ItShouldWalkEveryUpdatedAtPageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 staff users with distinct, deliberately NOT insertion-ordered
		// UpdatedAt (anti-correlated). The walk must visit each once in
		// ascending UpdatedAt order, not insertion order, so a
		// keySelector swap to another same-type field (e.g. CreatedAt)
		// turns this assertion RED.
		var baseDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same UpdatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var updatedAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"updated-at-walk-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetUpdatedAtAsync(this._Fixture, userId, updatedAt);
			seededIds.Add(userId);
			seededOrder.Add(updatedAt);
		}


		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(UpdatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await StaffUserTestHelper.SwapIdsAsync(this._Fixture, seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);
		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "updated_at",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = users.Select(u => u.Id).ToList();

		var updatedAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			seededIds.OrderBy(id => updatedAtById[id]).ThenBy(id => id).ToList()
		);

		var visitedSeededUserIds = visitedOrder.ToList();
		List<DateTime> observedOrder;
		{
			await using var db = this._Fixture.OpenDb();
			observedOrder = await db.Context.User
				.Where(u => u.Id.HasValue && visitedSeededUserIds.Contains(u.Id.Value))
				.OrderBy(u =>
					u.Id.HasValue ? visitedSeededUserIds.IndexOf(u.Id.Value) : -1
				)
				.Select(u => u.UpdatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task ItShouldWalkEveryFirstNamePageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// Deterministic, anti-correlated first names: insertion order is c,b,a while
		// the lexical (sort) order is a,b,c. The walk must return them in
		// lexical order, so a keySelector swap to the id (insertion) order
		// turns this assertion RED.
		var seededIds = new List<Guid>();
		var seededFirstNames = new List<string>();
		// Two rows share the same FirstName (i=0 and i=2), one has a
		// different value (i=1). The tiebreaker (Id ascending) must
		// determine the order of the two equal-key rows.
		var firstNames = new[] { "Alpha", "Bravo", "Alpha" };
		for (var i = 0; i < 3; i++) {
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"first-name-walk-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetFirstNameAsync(this._Fixture, userId, firstNames[i]);
			seededIds.Add(userId);
			seededFirstNames.Add(firstNames[i]);
		}
		var expectedOrder = seededIds
			.Zip(seededFirstNames, (id, n) => (id, n))
			.OrderBy(x => x.n, StringComparer.OrdinalIgnoreCase)
			.ThenBy(x => x.id)
			.Select(x => x.id)
			.ToList();

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "first_name",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = users.Select(u => u.Id).ToList();

		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task ItShouldWalkEveryLastNamePageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// Deterministic, anti-correlated last names: insertion order is c,b,a while
		// the lexical (sort) order is a,b,c. The walk must return them in
		// lexical order, so a keySelector swap to the id (insertion) order
		// turns this assertion RED.
		var seededIds = new List<Guid>();
		var seededLastNames = new List<string>();
		// Two rows share the same LastName (i=0 and i=2), one has a
		// different value (i=1). The tiebreaker (Id ascending) must
		// determine the order of the two equal-key rows.
		var lastNames = new[] { "Alpha", "Bravo", "Alpha" };
		for (var i = 0; i < 3; i++) {
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"last-name-walk-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetLastNameAsync(this._Fixture, userId, lastNames[i]);
			seededIds.Add(userId);
			seededLastNames.Add(lastNames[i]);
		}
		var expectedOrder = seededIds
			.Zip(seededLastNames, (id, n) => (id, n))
			.OrderBy(x => x.n, StringComparer.OrdinalIgnoreCase)
			.ThenBy(x => x.id)
			.Select(x => x.id)
			.ToList();

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "last_name",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = users.Select(u => u.Id).ToList();

		CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			visitedIds,
			seededIds,
			expectedOrder
		);
	}

	[Fact]
	public async Task ItShouldWalkEveryStatusPageWithoutOverlapOrGap() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 staff users with distinct, deliberately NOT insertion-ordered Status
		// (anti-correlated with insertion). The walk must visit each once in
		// ascending Status order. A keySelector swap to another same-type field
		// (e.g. IsFullAccess) turns this assertion RED.
		// UserStatus: Suspended = 30, Active = 40.
		var statuses = new[] { UserStatus.Suspended, UserStatus.Active, UserStatus.Suspended };
		var seededIds = new List<Guid>();
		for (var i = 0; i < 3; i++) {
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"status-walk-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetStatusAsync(this._Fixture, userId, statuses[i]);
			seededIds.Add(userId);
		}

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 1,
				sortId: "status",
				sortOrder: "asc"
			),
			page => page.Data,
			page => page.NextCursor
		);
		var visitedIds = users.Select(u => u.Id).ToList();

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
	public async Task ItShouldOrderStaffUsersByFullAccess() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		// 3 staff users with deliberately NOT insertion-ordered full-access state.
		// Ascending is_full_access must put the role-less user first, then the two
		// role holders ordered by Id, so a keySelector swap to another same-type
		// field (e.g. Status) turns this assertion RED.
		var fullAccessFlags = new[] { true, false, true };
		var seededIds = new List<Guid>();
		for (var i = 0; i < 3; i++) {
			var userId = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"full-access-order-{i}-{Guid.NewGuid():N}@example.com"
			);
			await StaffUserTestHelper.SetFullAccessAsync(this._Fixture, userId, fullAccessFlags[i]);
			seededIds.Add(userId);
		}

		var url = StaffUserTestHelper.GetFindUrl(
			limit: 100,
			sortId: "is_full_access",
			sortOrder: "asc"
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);

		var visitedOrder = result.Data
			.Select(user => user.Id)
			.Where(seededIds.Contains)
			.ToList();
		var expectedOrder = seededIds
			.Zip(fullAccessFlags, (id, fullAccess) => (id, fullAccess))
			.OrderBy(x => x.fullAccess)
			.ThenBy(x => x.id)
			.Select(x => x.id)
			.ToList();
		visitedOrder.Should().Equal(expectedOrder);
	}

	[Fact]
	public async Task ItShouldAcceptAnUppercaseSortId() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(limit: 5, sortId: "CREATED_AT")
		).WithSessionToken(token);

		using var response = await this._Http.SendAsync(request);

		// The handler dictionary resolves keys case-insensitively; an
		// ordinal-sensitive lookup would turn this into a 400.
		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldReturnWholeFilteredCollectionCountsWithMixedData() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"counts-{Guid.NewGuid():N}";

		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-owner@example.com",
			firstName: marker,
			lastName: "Owner",
			fullAccess: true
		);
		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-user@example.com",
			firstName: marker,
			lastName: "User"
		);
		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-suspended@example.com",
			firstName: marker,
			lastName: "Suspended",
			status: UserStatus.Suspended
		);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 1, q: marker),
			token
		);

		// limit=1 proves the counts are not the page length.
		result.Data.Should().HaveCount(1);
		result.TotalCount.Should().Be(3);
		result.Counts.Total.Should().Be(3);
		result.Counts.Active.Should().Be(2);
		result.Counts.Suspended.Should().Be(1);
		result.Counts.FullAccess.Should().Be(1);
	}

	[Fact]
	public async Task ItShouldFilterByAccessLevelAndKeepBothFacetCountsOverTheWholeCollection() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"access-{Guid.NewGuid():N}";

		for (var i = 0; i < 2; i++) {
			_ = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"{marker}-owner{i}@example.com",
				firstName: marker,
				lastName: "Owner",
				fullAccess: true
			);
		}
		for (var i = 0; i < 3; i++) {
			_ = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"{marker}-user{i}@example.com",
				firstName: marker,
				lastName: "User"
			);
		}

		// limit=1 proves the counts are not the page length; the facet ignores
		// its own filter, so selecting one choice keeps both counts.
		foreach (var (access, expectedTotal, expectedFullAccess) in new[] {
			("full_access", 2, true),
			("standard", 3, false),
			("full_access,standard", 5, (bool?)null),
		}) {
			using var response = await this._Http.SendWithSessionAsync(
				HttpMethod.Get,
				StaffUserTestHelper.GetFindUrl(limit: 1, q: marker, access: access),
				token
			);
			response.StatusCode.Should().Be(HttpStatusCode.OK);
			var result = await response.Content.ReadFromJsonAsync<FindResponse>();
			Assert.NotNull(result);

			result.TotalCount.Should().Be(expectedTotal);
			result.Counts.FullAccess.Should().Be(2);
			result.Counts.StandardAccess.Should().Be(3);
			if (expectedFullAccess is { } wanted) {
				result.Data.Should().OnlyContain(user => user.IsFullAccess == wanted);
			}
		}
	}

	[Fact]
	public async Task ItShouldPageThroughTheAccessFilteredCollectionWithoutSkippingRows() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"accesspage-{Guid.NewGuid():N}";
		for (var i = 0; i < 3; i++) {
			_ = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"{marker}-owner{i}@example.com",
				firstName: marker,
				lastName: "Owner",
				fullAccess: true
			);
			_ = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture,
				$"{marker}-user{i}@example.com",
				firstName: marker,
				lastName: "User"
			);
		}

		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: 2,
				q: marker,
				access: "full_access"
			),
			page => page.Data,
			page => page.NextCursor
		);

		users.Should().OnlyContain(user => user.IsFullAccess);
		users.Select(user => user.Id).Should().HaveCount(3).And.OnlyHaveUniqueItems();
	}

	[Fact]
	public async Task ItShouldReturnValidationProblemForUnknownAccessFilter() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(access: "admin"),
			token
		);
		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task ItShouldReturnTheAccountCreationDateOnEveryRow() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"since-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com",
			firstName: marker,
			lastName: "Since"
		);
		var createdAt = new DateTime(2025, 3, 4, 5, 6, 7, DateTimeKind.Utc);
		await StaffUserTestHelper.SetCreatedAtAsync(this._Fixture, userId, createdAt);

		var result = await this._FindAsync(token, marker);

		result.Data.Should().ContainSingle()
			.Which.CreatedAt.Should().BeCloseTo(createdAt, TimeSpan.FromSeconds(1));
	}

	[Fact]
	public async Task ItShouldReturnAssignedRoleNamesOnTheRow() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"roled-{Guid.NewGuid():N}";

		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com",
			firstName: marker,
			lastName: "Roled"
		);
		var roleName = $"Support-{marker}";
		await RoleTestHelper.AttachStaffRoleAsync(this._Fixture, userId, roleName);

		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 20, q: marker),
			token
		);

		var row = result.Data.Should()
			.ContainSingle(user => user.Email == $"{marker}@example.com")
			.Subject;
		row.Roles.Should().Equal(roleName);
	}

	[Fact]
	public async Task ItShouldCountConnectedStaffTodayAndOpenSessions() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var before = await this._ReadCountsAsync(token);

		var marker = $"session-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com"
		);
		_ = await this._AuthClient.LoginAsync($"{marker}@example.com", TestConstants.SeedPassword);
		await this._AddStaffSessionAsync(userId, DateTime.UtcNow.AddDays(1));

		var after = await this._ReadCountsAsync(token);

		// One member signed in today (connected +1) holding two open sessions.
		after.ConnectedToday.Should().Be(before.ConnectedToday + 1);
		after.OpenSessions.Should().Be(before.OpenSessions + 2);
	}

	[Fact]
	public async Task ItShouldKeepCountingAMemberConnectedTodayAfterTheyLoggedOut() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var before = await this._ReadCountsAsync(token);

		var marker = $"loggedout-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com"
		);
		_ = await this._AuthClient.LoginAsync($"{marker}@example.com", TestConstants.SeedPassword);
		using (var scope = this._Fixture.Factory.Services.CreateScope()) {
			var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			_ = await dbContext.Session
				.Where(session => session.UserId == userId)
				.ExecuteDeleteAsync();
		}

		var after = await this._ReadCountsAsync(token);

		after.ConnectedToday.Should().Be(before.ConnectedToday + 1);
		after.OpenSessions.Should().Be(before.OpenSessions);
	}

	[Fact]
	public async Task ItShouldNotCountAnImpersonationSessionAsConnectedToday() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var before = await this._ReadCountsAsync(token);

		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"imp-{Guid.NewGuid():N}@example.com"
		);
		await this._AddStaffSessionAsync(
			userId,
			DateTime.UtcNow.AddDays(1),
			isImpersonation: true
		);

		var after = await this._ReadCountsAsync(token);

		after.ConnectedToday.Should().Be(before.ConnectedToday);
	}

	[Fact]
	public async Task ItShouldNotCountAnExpiredSessionAsOpen() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var before = await this._ReadCountsAsync(token);

		var marker = $"expired-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com"
		);
		await this._AddStaffSessionAsync(userId, DateTime.UtcNow.AddDays(-1));

		var after = await this._ReadCountsAsync(token);

		after.OpenSessions.Should().Be(before.OpenSessions);
		// No sign-in happened: a lone expired session row is not « connected today ».
		after.ConnectedToday.Should().Be(before.ConnectedToday);
	}

	[Fact]
	public async Task ItShouldReturnOpenSessionsAndLastSignInOnEachRow() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"signin-{Guid.NewGuid():N}";
		var email = $"{marker}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			email,
			firstName: marker
		);
		var neverSignedInId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-never@example.com",
			firstName: marker
		);
		var before = DateTime.UtcNow.AddSeconds(-2);
		_ = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		// One more open session and an expired one.
		await this._AddStaffSessionAsync(userId, DateTime.UtcNow.AddDays(2));
		await this._AddStaffSessionAsync(userId, DateTime.UtcNow.AddDays(-1));

		var result = await this._FindAsync(token, marker);

		var row = result.Data.Should().ContainSingle(user => user.Id == userId).Subject;
		row.OpenSessions.Should().Be(2);
		row.LastSignInAt.Should().BeAfter(before);

		var never = result.Data.Should().ContainSingle(user => user.Id == neverSignedInId).Subject;
		never.OpenSessions.Should().Be(0);
		never.LastSignInAt.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldKeepTheLastSignInAfterLogoutAndSessionCleanup() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"durable-{Guid.NewGuid():N}";
		var email = $"{marker}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			email,
			firstName: marker
		);
		var before = DateTime.UtcNow.AddSeconds(-2);
		_ = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		// Logout and the expiry cleanup both hard-delete session rows.
		using (var scope = this._Fixture.Factory.Services.CreateScope()) {
			var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();
			_ = await dbContext.Session
				.Where(session => session.UserId == userId)
				.ExecuteDeleteAsync();
		}

		var result = await this._FindAsync(token, marker);

		var row = result.Data.Should().ContainSingle(user => user.Id == userId).Subject;
		row.OpenSessions.Should().Be(0);
		row.LastSignInAt.Should().BeAfter(before);
	}

	[Fact]
	public async Task ItShouldNotTreatAnImpersonationSessionAsASignIn() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"impers-{Guid.NewGuid():N}";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com",
			firstName: marker
		);
		await this._AddStaffSessionAsync(
			userId,
			DateTime.UtcNow.AddDays(1),
			DateTime.UtcNow.AddHours(-1),
			isImpersonation: true
		);

		var result = await this._FindAsync(token, marker);

		var row = result.Data.Should().ContainSingle(user => user.Id == userId).Subject;
		row.LastSignInAt.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldReturnWhoInvitedTheMemberFromTheAcceptedInvitation() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"invitedby-{Guid.NewGuid():N}";
		var invitedEmail = $"{marker}@example.com";
		var directEmail = $"{marker}-direct@example.com";
		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, invitedEmail, firstName: marker
		);
		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, directEmail, firstName: marker
		);
		var inviterId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-inviter@example.com",
			firstName: "Ines",
			lastName: "Inviter"
		);
		// A revoked invitation by someone else must not be reported.
		var revokerId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}-revoker@example.com",
			firstName: "Rex",
			lastName: "Revoker"
		);
		await InvitationTestHelper.SeedStaffInvitationAsync(
			this._Fixture,
			invitedEmail,
			revokerId,
			InvitationStatus.Revoked
		);
		await InvitationTestHelper.SeedStaffInvitationAsync(
			this._Fixture,
			invitedEmail,
			inviterId,
			InvitationStatus.Accepted
		);

		var result = await this._FindAsync(token, marker);

		result.Data.Should().ContainSingle(user => user.Email == invitedEmail)
			.Which.InvitedByName.Should().Be("Ines Inviter");
		result.Data.Should().ContainSingle(user => user.Email == directEmail)
			.Which.InvitedByName.Should().BeNull();
	}

	[Fact]
	public async Task ItShouldReturnRoleCountsOverTheWholeFilteredCollection() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"profiles-{Guid.NewGuid():N}";
		var firstUserId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-1@example.com", firstName: marker
		);
		var secondUserId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-2@example.com", firstName: marker
		);
		_ = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-3@example.com", firstName: marker
		);
		var sharedRoleName = $"Shared-{marker}";
		var soloRoleName = $"Solo-{marker}";
		var sharedRoleId = await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, sharedRoleName);
		var soloRoleId = await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, soloRoleName);
		await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, firstUserId, sharedRoleId);
		await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, secondUserId, sharedRoleId);
		await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, secondUserId, soloRoleId);

		// limit=1: the breakdown is not the page.
		var result = await this._FindAsync(token, marker, limit: 1);

		result.Data.Should().HaveCount(1);
		result.Counts.RoleCounts.Should().Contain(profile =>
			profile.RoleId == sharedRoleId && profile.Name == sharedRoleName && profile.Count == 2
		);
		result.Counts.RoleCounts.Should().Contain(profile =>
			profile.RoleId == soloRoleId && profile.Count == 1
		);
		result.Counts.RoleCounts.Should().HaveCount(2);
	}

	[Fact]
	public async Task ItShouldExcludeMembersHoldingTheRoleById() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"excl-{Guid.NewGuid():N}";
		var support = await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, $"Support {marker}");
		// A similar name must not be caught by the exclusion.
		var supportLead = await RoleTestHelper.CreateStaffRoleAsync(
			this._Fixture,
			$"Support Lead {marker}"
		);
		var inRole = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-a@example.com", firstName: marker);
		var inSimilarRole = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-b@example.com", firstName: marker);
		var noRole = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"{marker}-c@example.com", firstName: marker);
		await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, inRole, support);
		await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, inSimilarRole, supportLead);

		var ids = await this._FindAllIdsAsync(token, marker, support, limit: 50);

		ids.Should().BeEquivalentTo([inSimilarRole, noRole]);
	}

	[Fact]
	public async Task ItShouldExcludeByRoleAcrossPages() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var marker = $"exclpage-{Guid.NewGuid():N}";
		var role = await RoleTestHelper.CreateStaffRoleAsync(this._Fixture, $"Role {marker}");
		var kept = new List<Guid>();
		for (var i = 0; i < 5; i++) {
			var id = await StaffUserTestHelper.SeedStaffUserAsync(
				this._Fixture, $"{marker}-{i}@example.com", firstName: marker);
			if (i % 2 == 0) {
				await RoleTestHelper.AssignStaffRoleAsync(this._Fixture, id, role);
			} else {
				kept.Add(id);
			}
		}

		// One row per page: the excluded members must not leave holes or repeats.
		var ids = await this._FindAllIdsAsync(token, marker, role, limit: 1);

		ids.Should().BeEquivalentTo(kept);
		ids.Should().OnlyHaveUniqueItems();
	}

	[Fact]
	public async Task ItShouldRejectAMalformedExcludeRoleId() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			StaffUserTestHelper.GetFindUrl(excludeRoleId: "not-a-guid"),
			token
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	private async Task<List<Guid>> _FindAllIdsAsync(
		string token,
		string marker,
		Guid excludeRoleId,
		int limit
	) {
		var users = await CursorWalkAssertions.WalkAllPagesAsync<
			FindResponse,
			StaffUserItemDto
		>(
			this._Http,
			token,
			cursor => StaffUserTestHelper.GetFindUrl(
				cursor: cursor,
				limit: limit,
				q: marker,
				excludeRoleId: excludeRoleId.ToString()
			),
			page => page.Data,
			page => page.NextCursor
		);

		return users.Select(user => user.Id).ToList();
	}

	private async Task<FindResponse> _FindAsync(string token, string marker, int limit = 50) {
		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: limit, q: marker),
			token
		);
		return result;
	}

	private async Task _AddStaffSessionAsync(
		Guid userId,
		DateTime expiresAt,
		DateTime? createdAt = null,
		bool isImpersonation = false
	) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var token = Guid.NewGuid().ToString("N");
		_ = await dbContext.Session.AddAsync(new Session {
			UserId = userId,
			Token = token,
			ExpiresAt = expiresAt,
			IsImpersonation = isImpersonation,
		});
		await dbContext.SaveChangesAsync();

		// SaveChanges stamps CreatedAt on insert; backdate it afterwards.
		if (createdAt is not null) {
			_ = await dbContext.Session
				.Where(session => session.Token == token)
				.ExecuteUpdateAsync(setters => setters.SetProperty(
					session => session.CreatedAt,
					createdAt.Value
				));
		}
	}

	private async Task<StaffUserCountsDto> _ReadCountsAsync(string token) {
		var result = await this._Http.GetOkAsync<FindResponse>(
			StaffUserTestHelper.GetFindUrl(limit: 1),
			token
		);
		return result.Counts;
	}

	private async Task _SetStaffUserDeletedStateAsync(
		Guid userId,
		bool deleteUser = false,
		bool deleteAccount = false
	) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var user = await dbContext.User.FirstAsync(u => u.Id == userId);
		var account = await dbContext.UserAccount.FirstAsync(ua =>
			ua.UserId == user.Id && ua.Scope == AccountScope.Staff
		);

		user.IsDeleted = deleteUser;
		account.IsDeleted = deleteAccount;

		await dbContext.SaveChangesAsync();
	}

	private record FindResponse {
		public List<StaffUserItemDto> Data { get; init; } = [];
		public string? NextCursor { get; init; }
		public int TotalCount { get; init; }
		public StaffUserCountsDto Counts { get; init; } = new();
	}

	private record StaffUserCountsDto {
		public int Total { get; init; }
		public int Active { get; init; }
		public int Suspended { get; init; }
		public int FullAccess { get; init; }
		public int StandardAccess { get; init; }
		public int ConnectedToday { get; init; }
		public int OpenSessions { get; init; }
		public List<ProfileCountDto> RoleCounts { get; init; } = [];
	}

	private record ProfileCountDto {
		public Guid RoleId { get; init; }
		public string Name { get; init; } = string.Empty;
		public int Count { get; init; }
	}

	private record StaffUserItemDto {
		public Guid Id { get; init; }
		public string Email { get; init; } = string.Empty;
		public string? LastName { get; init; }
		public string? FirstName { get; init; }
		public string? AvatarUrl { get; init; }
		public string Status { get; init; } = string.Empty;
		public bool IsFullAccess { get; init; }
		public List<string> Roles { get; init; } = [];
		public int OpenSessions { get; init; }
		public DateTime? LastSignInAt { get; init; }
		public string? InvitedByName { get; init; }
		public DateTime CreatedAt { get; init; }
	}

	private static async Task<AppProblemDetails?> _ReadProblemAsync(
		HttpResponseMessage response
	) {
		return await response.Content.ReadFromJsonAsync<AppProblemDetails>();
	}
}
