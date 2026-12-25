
using System.Globalization;
using System.Net;
using System.Reflection;

using FluentAssertions;

using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Impersonations.Audit;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Posts.Audit;
using PublyApp.Api.Modules.SystemNotices.Audit;
using PublyApp.Api.Modules.Tenants.Audit;

using Xunit;

using FromQueryAttribute = Microsoft.AspNetCore.Mvc.FromQueryAttribute;

namespace PublyApp.Api.Modules.AuditLogs.Handlers.Staff;

public sealed class FindAuditLogsSpec
	: IClassFixture<ApiFixture> {
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;
	private readonly ApiFixture _Fixture;
	public static TheoryData<string> MalformedActionsCsv {
		get {
			return new() {
			",",
			$"{AuthAuditActions.Auth.Login.Succeeded},",
			$"{AuthAuditActions.Auth.Login.Succeeded},,"
				+ InvitationAuditActions.Invitation.Created,
		};
		}
	}

	public static TheoryData<string, string> QueryParameterNames {
		get {
			return new() {
			{ nameof(FindAuditLogsQuery.UserId), "user_id" },
			{ nameof(FindAuditLogsQuery.Actions), "actions" },
			{ nameof(FindAuditLogsQuery.TargetId), "target_id" },
			{ nameof(FindAuditLogsQuery.StartDate), "start_date" },
			{ nameof(FindAuditLogsQuery.EndDate), "end_date" },
			{ nameof(FindAuditLogsQuery.UnknownActor), "unknown_actor" },
			{ nameof(FindAuditLogsQuery.TimeZone), "time_zone" },
		};
		}
	}

	public FindAuditLogsSpec(ApiFixture fixture) {
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
		this._Fixture = fixture;
	}

	[Theory]
	[MemberData(nameof(FindAuditLogsSpec.QueryParameterNames))]
	public void
	ItShouldDeclareSnakeCaseQueryParameterNames(
		string propertyName,
		string expectedName
	) {
		var property = typeof(FindAuditLogsQuery)
			.GetProperty(propertyName);
		var attribute = property?
			.GetCustomAttribute<FromQueryAttribute>();

		attribute.Should().NotBeNull();
		if (attribute is null) {
			return;
		}
		attribute.Name.Should().Be(expectedName);
	}

	[Fact]
	public async Task
	ItShouldReturnOkWithDefaultPagination() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		var logId =
			await AuditLogTestHelper
				.SeedAuditLogAsync(
					this._Fixture.Factory,
					userId,
					InvitationAuditActions.Invitation.Created
				);

		var url = AuditLogTestHelper.GetFindUrl();
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().NotBeNull();
		result.Data.Should().Contain(
			a => a.Id == logId
		);
	}

	[Fact]
	public async Task
	ItShouldReturnNextCursorWhenMoreResultsExist() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		for (var i = 0; i < 3; i++) {
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId,
				AuthAuditActions.Auth.Login.Succeeded
			);
		}

		var url = AuditLogTestHelper.GetFindUrl(
			limit: 2
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Count.Should().Be(2);
		result.NextCursor.Should()
			.NotBeNullOrEmpty();
	}

	[Fact]
	public async Task
	ItShouldReturnWholeHistoryCountsForTheStatCardsAndPanels() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// A fresh actor, so its panel counter is exactly what this test seeds;
		// the action and window figures only have to contain the new rows.
		var marker = $"counts-{Guid.NewGuid():N}";
		var actorId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			$"{marker}@example.com",
			firstName: marker,
			lastName: "Actor"
		);

		for (var index = 0; index < 2; index++) {
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				actorId,
				AuthAuditActions.Auth.Login.Failed
			);
		}

		var result = await this._Http.GetOkAsync<FindResponse>(
			AuditLogTestHelper.GetFindUrl(limit: 1),
			token
		);

		// The figures are whole-history facets, not the page's own length.
		result.Data.Should().HaveCount(1);
		result.Counts.Today.Should().BeGreaterOrEqualTo(2);
		result.Counts.Last30Days
			.Should().BeGreaterOrEqualTo(result.Counts.Today);
		result.Counts.ByAction
			.Should()
			.Contain(count =>
				count.Action == AuthAuditActions.Auth.Login.Failed
				&& count.Count >= 2
			);
		var actorRow = result.Counts.ByActor
			.Should()
			.ContainSingle(count =>
				count.UserId == actorId
			)
			.Subject;
		actorRow.Name.Should().Be($"{marker} Actor");
		actorRow.Count.Should().Be(2);
	}

	[Fact]
	public async Task
	ItShouldFilterToTheEventsWithoutAnActor() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var actorId =
			await AuditLogTestHelper.GetUserIdByEmailAsync(
				this._Fixture.Factory,
				TestConstants.StaffAdminEmail
			);

		// One event with an actor, one without (an unknown-account attempt):
		// the « (unknown) » facet must return exactly the latter.
		var actorRowId =
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				actorId,
				AuthAuditActions.Auth.Login.Failed
			);
		var unknownActorRowId =
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId: null,
				AuthAuditActions.Auth.Login.Failed
			);

		var result = await this._Http.GetOkAsync<FindResponse>(
			AuditLogTestHelper.GetFindUrl(unknownActor: true),
			token
		);

		result.Data.Should()
			.Contain(row => row.Id == unknownActorRowId);
		result.Data.Should()
			.NotContain(row => row.Id == actorRowId);
		result.Data.Should()
			.OnlyContain(row => row.UserId == null);
	}

	[Fact]
	public async Task
	ItShouldScopeByActionFacetToTheRequestedWindow() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var actorId =
			await AuditLogTestHelper.GetUserIdByEmailAsync(
				this._Fixture.Factory,
				TestConstants.StaffAdminEmail
			);

		// One row inside the window, one outside it. Both are the same
		// action, so the only thing separating them is the period.
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			actorId,
			PostAuditActions.Post.Created,
			createdAt: new DateTime(
				2019, 5, 2, 12, 0, 0, DateTimeKind.Utc
			)
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			actorId,
			PostAuditActions.Post.Created,
			createdAt: new DateTime(
				2019, 5, 10, 12, 0, 0, DateTimeKind.Utc
			)
		);

		var scoped = await this._GetCountsAsync(
			AuditLogTestHelper.GetFindUrl(
				startDate: "2019-05-01",
				endDate: "2019-05-03"
			),
			token
		);
		var scopedRow = scoped.ByAction
			.Should()
			.ContainSingle(count =>
				count.Action == PostAuditActions.Post.Created
			)
			.Subject;
		scopedRow.Count.Should().Be(1);

		var unscoped = await this._GetCountsAsync(
			AuditLogTestHelper.GetFindUrl(),
			token
		);
		var unscopedRow = unscoped.ByAction
			.Should()
			.ContainSingle(count =>
				count.Action == PostAuditActions.Post.Created
			)
			.Subject;
		unscopedRow.Count.Should().BeGreaterOrEqualTo(2);
	}

	private async Task<AuditLogCounts> _GetCountsAsync(
		string url,
		string token
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);
		response.StatusCode.Should()
			.Be(
				HttpStatusCode.OK,
				await response.Content.ReadAsStringAsync()
			);

		var result = await response.Content
			.ReadFromJsonAsync<FindResponse>();
		result.Should().NotBeNull();
		Assert.NotNull(result);
		return result.Counts;
	}

	[Fact]
	public async Task
	ItShouldFilterByAction() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			TenantAuditActions.Tenant.Suspended
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			TenantAuditActions.Tenant.Reactivated
		);

		var url = AuditLogTestHelper.GetFindUrl(
			actions: [TenantAuditActions.Tenant.Suspended]
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().AllSatisfy(
					a => a.Action.Should()
						.Be(TenantAuditActions.Tenant.Suspended)
				);
	}

	[Fact]
	public async Task
	ItShouldFilterByMultipleActionsWhenActionsProvided() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		var firstLogId =
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId,
				AuthAuditActions.Auth.Login.Succeeded
			);
		var secondLogId =
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId,
				InvitationAuditActions.Invitation.Created
			);
		var thirdLogId =
			await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId,
				TenantAuditActions.Tenant.Suspended
			);

		var url = AuditLogTestHelper.GetFindUrl(
			actions: [
				AuthAuditActions.Auth.Login.Succeeded,
				InvitationAuditActions.Invitation.Created,
			]
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().Contain(
					a => a.Id == firstLogId
				);
		result.Data.Should().Contain(
			a => a.Id == secondLogId
		);
		result.Data.Should().NotContain(
			a => a.Id == thirdLogId
		);
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenAnyActionIsUnknown() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl(
			actions: [
				AuthAuditActions.Auth.Login.Succeeded,
				"totally.fake",
			]
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			return;
		}
		problem.Errors.Should().ContainKey("actions");
		problem.Errors.Should().NotContainKey(string.Empty);
	}

	[Theory]
	[MemberData(nameof(FindAuditLogsSpec.MalformedActionsCsv))]
	public async Task
	ItShouldReturn422WithActionsErrorWhenActionsCsvContainsEmptyToken(
		string actions
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl()
			+ "?actions="
			+ Uri.EscapeDataString(actions);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			return;
		}
		problem.Errors.Should().ContainKey("actions");
		problem.Errors.Should().NotContainKey(string.Empty);
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenMoreActionsThanTheRegistryHoldsAreProvided() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		// The bound is the registry's own size — a category selection may
		// already list more than the old fixed 50 (#2286).
		var actions = new List<string>();
		for (var i = 0; i <= AuditActionsRegistry.All.Count; i++) {
			actions.Add(AuthAuditActions.Auth.Login.Succeeded);
		}

		var url = AuditLogTestHelper.GetFindUrl(
			actions: actions
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			return;
		}
		problem.Errors.Should().ContainKey("actions");
		problem.Errors.Should().NotContainKey(string.Empty);
	}

	[Fact]
	public async Task
	ItShouldReturnWireNamedMessagesForQueryValidationErrors() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl()
			+ "?user_id=abc&start_date=not-a-date";
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			return;
		}
		problem.Errors["user_id"].Should()
			.Contain("user_id must be a valid GUID");
		problem.Errors["start_date"].Should()
			.Contain("start_date must be a valid ISO 8601 date");
	}

	[Fact]
	public async Task
	ItShouldFilterByUserId() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			SystemNoticeAuditActions.System.Notice.Created
		);

		var url = AuditLogTestHelper.GetFindUrl(
			userId: userId.ToString()
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().AllSatisfy(
					a => a.UserId.Should().Be(userId)
				);
	}

	[Fact]
	public async Task
	ItShouldFilterByDateRange() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			ImpersonationAuditActions.Impersonation.Started
		);

		var now = DateTime.UtcNow;
		var startDate = now
			.AddMinutes(-5).ToString("o");
		var endDate = now
			.AddMinutes(5).ToString("o");

		var url = AuditLogTestHelper.GetFindUrl(
			startDate: startDate,
			endDate: endDate
		);
		var result = await this._Http.GetOkAsync<FindResponse>(url, token);
		result.Data.Should().NotBeEmpty();
	}

	// Seeds the first and last instants of the local days start..end, and their
	// two neighbours outside: exactly the first two belong to the window.
	[Theory]
	[InlineData("Indian/Antananarivo", "2018-06-10", "2018-06-11", "2018-06-09T21:00:00Z", "2018-06-11T21:00:00Z")]
	// The last day has 23 hours, then 25.
	[InlineData("America/New_York", "2018-03-10", "2018-03-11", "2018-03-10T05:00:00Z", "2018-03-12T04:00:00Z")]
	[InlineData("America/New_York", "2018-11-03", "2018-11-04", "2018-11-03T04:00:00Z", "2018-11-05T05:00:00Z")]
	// 23:59:59 does not exist on the last day: clocks jump from 23:00 to 00:00.
	[InlineData("America/Nuuk", "2025-03-28", "2025-03-29", "2025-03-28T02:00:00Z", "2025-03-30T01:00:00Z")]
	[InlineData("Mars/Olympus", "2017-06-10", "2017-06-11", "2017-06-10T00:00:00Z", "2017-06-12T00:00:00Z")]
	public async Task ItShouldListAndExportTheSameLocalDays(
		string timeZone,
		string startDate,
		string endDate,
		string startUtc,
		string endExclusiveUtc
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var start = DateTime.Parse(
			startUtc, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal
		);
		var end = DateTime.Parse(
			endExclusiveUtc, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal
		);
		var ids = new List<Guid>();
		foreach (var createdAt in new[] {
			start, end.AddMilliseconds(-1), start.AddMilliseconds(-1), end,
		}) {
			ids.Add(await AuditLogTestHelper.SeedAuditLogAsync(
				this._Fixture.Factory,
				userId: null,
				AuthAuditActions.Auth.Login.Failed,
				createdAt: createdAt
			));
		}

		// The front's own wire form for an inclusive end.
		var list = await this._Http.GetOkAsync<FindResponse>(
			AuditLogTestHelper.GetFindUrl(
				startDate: startDate, endDate: $"{endDate}T23:59:59", timeZone: timeZone
			),
			token
		);
		using var export = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			AuditLogTestHelper.GetExportUrl(
				"csv", startDate: startDate, endDate: $"{endDate}T23:59:59", timeZone: timeZone
			),
			token
		);
		var csv = await export.Content.ReadAsStringAsync();

		list.Data.Select(row => row.Id).Should().BeEquivalentTo(ids.Take(2));
		ids.Select(id => csv.Contains(id.ToString(), StringComparison.Ordinal))
			.Should().Equal(true, true, false, false);
	}

	[Fact]
	public async Task ItShouldAcceptTheFirstAndLastRepresentableDaysWithATimeZone() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		foreach (var timeZone in new[] { "Indian/Antananarivo", "America/New_York" }) {
			using var response = await this._Http.SendWithSessionAsync(
				HttpMethod.Get,
				AuditLogTestHelper.GetFindUrl(
					startDate: "0001-01-01", endDate: "9999-12-31T23:59:59", timeZone: timeZone
				),
				token
			);

			response.StatusCode.Should().Be(HttpStatusCode.OK);
		}
	}

	[Fact]
	public async Task ItShouldReturn422WhenTheTimeZoneIsTooLong() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var timeZone = new string('x', 65);

		foreach (var url in new[] {
			AuditLogTestHelper.GetFindUrl(timeZone: timeZone),
			AuditLogTestHelper.GetExportUrl("csv", timeZone: timeZone),
		}) {
			using var response = await this._Http.SendWithSessionAsync(HttpMethod.Get, url, token);

			response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
			await response.ShouldHaveValidationErrorAsync("time_zone");
		}
	}

	[Fact]
	public async Task ItShouldCountTodayInTheZoneSentByTheViewer() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		// Pacific/Kiritimati is UTC+14 all year: its day never starts at UTC
		// midnight. An event halfway between the two day starts is inside
		// exactly one of the two days.
		var now = DateTime.UtcNow;
		var utcStart = now.Date;
		var zoneStart = now.AddHours(14).Date.AddHours(-14);
		var inZoneUrl = AuditLogTestHelper.GetFindUrl(limit: 1, timeZone: "Pacific/Kiritimati");
		var before = await this._Http.GetOkAsync<FindResponse>(inZoneUrl, token);
		_ = await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId: null,
			AuthAuditActions.Auth.Login.Failed,
			createdAt: utcStart + ((zoneStart - utcStart) / 2)
		);

		var after = await this._Http.GetOkAsync<FindResponse>(inZoneUrl, token);

		(after.Counts.Today - before.Counts.Today).Should().Be(zoneStart < utcStart ? 1 : 0);
	}

	[Fact]
	public async Task
	ItShouldAcceptDateOnlyStartDateAndFilterAsUtc() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		var logId =
			await AuditLogTestHelper
				.SeedAuditLogAsync(
					this._Fixture.Factory,
					userId,
					ImpersonationAuditActions.Impersonation.Started
				);

		// The dashboard sends a date-only start_date (its wire form). It must
		// be read as UTC midnight: an Unspecified DateTime is rejected by
		// Npgsql for a timestamptz column, which surfaced as a 500.
		var yesterday = DateTime.UtcNow
			.AddDays(-1).ToString(
				"yyyy-MM-dd",
				CultureInfo.InvariantCulture
			);
		var tomorrow = DateTime.UtcNow
			.AddDays(1).ToString(
				"yyyy-MM-dd",
				CultureInfo.InvariantCulture
			);

		var startRequest = new HttpRequestMessage(
			HttpMethod.Get,
			AuditLogTestHelper.GetFindUrl(
				startDate: yesterday,
				limit: 1
			)
		).WithSessionToken(token);

		using var startResponse =
			await this._Http.SendAsync(startRequest);

		startResponse.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var startResult = await startResponse.Content
			.ReadFromJsonAsync<FindResponse>();
		startResult.Should().NotBeNull();
		Assert.NotNull(startResult);
		startResult.Data.Should()
			.Contain(a => a.Id == logId);

		var futureRequest = new HttpRequestMessage(
			HttpMethod.Get,
			AuditLogTestHelper.GetFindUrl(
				startDate: tomorrow,
				limit: 1
			)
		).WithSessionToken(token);

		using var futureResponse =
			await this._Http.SendAsync(futureRequest);

		futureResponse.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var futureResult = await futureResponse.Content
			.ReadFromJsonAsync<FindResponse>();
		futureResult.Should().NotBeNull();
		Assert.NotNull(futureResult);
		futureResult.Data.Should()
			.NotContain(a => a.Id == logId);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestForInvalidCursor() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl(
			cursor: "not-a-guid"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenStartDateAfterEndDate() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl(
			startDate: "2025-12-31T00:00:00Z",
			endDate: "2025-01-01T00:00:00Z"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			return;
		}
		problem.Errors.Should().ContainKey("start_date");
		problem.Errors.Should().NotContainKey(string.Empty);
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenStartDateIsMalformed() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl(
			startDate: "not-a-date"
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
	ItShouldReturn422WhenUserIdIsNotValidGuid() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl(
			userId: "abc"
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
	ItShouldReturnUnauthorizedWithoutSession() {
		var url = AuditLogTestHelper.GetFindUrl();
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
	ItShouldReturnForbiddenForNonStaffUser() {
		var token =
			await this._AuthClient.LoginAsAcmeAdminAsync();

		var url = AuditLogTestHelper.GetFindUrl();
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var token =
			await this._AuthClient.LoginAsync(
				TestConstants.StaffUserEmail,
				TestConstants.SeedPassword
			);

		var url = AuditLogTestHelper.GetFindUrl();
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	private record FindResponse {
		public List<AuditLogListItem> Data { get; init; } = [];
		public string? NextCursor { get; init; }
		public AuditLogCounts Counts { get; init; } = new();
	}

	private record AuditLogCounts {
		public int Today { get; init; }
		public int Last30Days { get; init; }
		public List<AuditLogActionCount> ByAction { get; init; } = [];
		public List<AuditLogActorCount> ByActor { get; init; } = [];
	}

	private record AuditLogActionCount {
		public string Action { get; init; } = string.Empty;
		public int Count { get; init; }
	}

	private record AuditLogActorCount {
		public Guid? UserId { get; init; }
		public string Name { get; init; } = string.Empty;
		public int Count { get; init; }
	}

	private record AuditLogListItem {
		public Guid Id { get; init; }
		public Guid? UserId { get; init; }
		public string UserName { get; init; }
			= string.Empty;
		public string UserEmail { get; init; }
			= string.Empty;
		public string Action { get; init; }
			= string.Empty;
		public Guid? TargetId { get; init; }
		public string? IpAddress { get; init; }
		public DateTime CreatedAt { get; init; }
	}
}
