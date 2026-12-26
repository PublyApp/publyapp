
using System.Net;
using System.Reflection;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Impersonations.Audit;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.SystemNotices.Audit;

using Xunit;

using FromQueryAttribute = Microsoft.AspNetCore.Mvc.FromQueryAttribute;

namespace PublyApp.Api.Modules.AuditLogs.Handlers.Staff;
// _SetExportMaxRows mutates the global AppEnvironment
// singleton via reflection. DisableParallelization
// ensures this class never overlaps with other test
// classes that might hit the export endpoint.
[CollectionDefinition(
	"AuditLogExport",
	DisableParallelization = true
)]
public class AuditLogExportCollection;

[Collection("AuditLogExport")]
public sealed class ExportAuditLogsSpec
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
			{ nameof(ExportAuditLogsQuery.Format), "format" },
			{ nameof(ExportAuditLogsQuery.UserId), "user_id" },
			{ nameof(ExportAuditLogsQuery.Actions), "actions" },
			{ nameof(ExportAuditLogsQuery.TargetId), "target_id" },
			{ nameof(ExportAuditLogsQuery.StartDate), "start_date" },
			{ nameof(ExportAuditLogsQuery.EndDate), "end_date" },
			{ nameof(ExportAuditLogsQuery.Search), "q" },
			{ nameof(ExportAuditLogsQuery.UnknownActor), "unknown_actor" },
		};
		}
	}

	public ExportAuditLogsSpec(ApiFixture fixture) {
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
		this._Fixture = fixture;
	}

	[Theory]
	[MemberData(nameof(ExportAuditLogsSpec.QueryParameterNames))]
	public void
	ItShouldDeclareSnakeCaseQueryParameterNames(
		string propertyName,
		string expectedName
	) {
		var property = typeof(ExportAuditLogsQuery)
			.GetProperty(propertyName);
		var attribute = property?
			.GetCustomAttribute<FromQueryAttribute>();

		attribute.Should().NotBeNull();
		if (attribute is null) {
			return;
		}
		attribute.Name.Should().Be(expectedName);
	}

	[Theory]
	[InlineData("fr", ';')]
	[InlineData("en", ',')]
	[InlineData("", ',')]
	[InlineData(null, ',')]
	public async Task ItShouldSeparateCsvColumnsByTheViewerLanguage(
		string? language, char separator
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var userId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory, TestConstants.StaffAdminEmail
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory, userId, AuthAuditActions.Auth.Login.Succeeded
		);

		var request = new HttpRequestMessage(
			HttpMethod.Get,
			AuditLogTestHelper.GetExportUrl("csv", language: language)
		).WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var bytes = await response.Content.ReadAsByteArrayAsync();
		bytes.Take(6).Should().Equal(0xEF, 0xBB, 0xBF, (byte)'I', (byte)'d', (byte)separator);
	}

	[Fact]
	public async Task ItShouldReturn422ForAnUnsupportedCsvLanguage() {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var request = new HttpRequestMessage(
			HttpMethod.Get,
			AuditLogTestHelper.GetExportUrl("csv", language: "de")
		).WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldReturnCsvWithValidFormat() {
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
			AuthAuditActions.Auth.Login.Succeeded
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		Assert.NotNull(response.Content.Headers.ContentType);
		response.Content.Headers.ContentType
					.MediaType.Should().Be("text/csv");

		var dispositionHeader =
			response.Content.Headers
				.ContentDisposition;
		dispositionHeader.Should().NotBeNull();
		Assert.NotNull(dispositionHeader);
		dispositionHeader.DispositionType.Should()
					.Be("attachment");
		dispositionHeader.FileName.Should()
			.StartWith("audit-logs-")
			.And.EndWith(".csv");

		var content = await response.Content
			.ReadAsStringAsync();
		content.Should().StartWith("Id,UserName");
		content.Should().Contain(
			AuthAuditActions.Auth.Login.Succeeded
		);
	}

	[Fact]
	public async Task
	ItShouldReturnJsonWithValidFormat() {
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
			InvitationAuditActions.Invitation.Accepted
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"json"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		Assert.NotNull(response.Content.Headers.ContentType);
		response.Content.Headers.ContentType
					.MediaType.Should()
					.Be("application/json");

		var content = await response.Content
			.ReadAsStringAsync();
		content.Should().StartWith("[");
		content.Should().EndWith("]");
		content.Should().Contain(
			InvitationAuditActions.Invitation.Accepted
		);
	}

	[Fact]
	public async Task
	ItShouldReturn422ForInvalidFormat() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl(
			"xml"
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
	}

	[Theory]
	[MemberData(nameof(ExportAuditLogsSpec.MalformedActionsCsv))]
	public async Task
	ItShouldReturn422WithActionsErrorWhenActionsCsvContainsEmptyToken(
		string actions
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl("csv")
			+ "&actions="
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
	ItShouldApplyFiltersToExport() {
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
			RoleAuditActions.Staff.Role.Created
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			ImpersonationAuditActions.Impersonation.Ended
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: [RoleAuditActions.Staff.Role.Created]
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var content = await response.Content
			.ReadAsStringAsync();
		content.Should().Contain(
			RoleAuditActions.Staff.Role.Created
		);
		content.Should().NotContain(
			ImpersonationAuditActions.Impersonation.Ended
		);
	}

	[Fact]
	public async Task
	ItShouldFilterExportToTheEventsWithoutAnActor() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);
		var seededAction = AuthAuditActions.Auth.Login.Failed;
		var actorMarker =
			$"actor-row-{Guid.NewGuid().ToString()[..8]}";
		var unknownActorMarker =
			$"unknown-actor-row-{Guid.NewGuid().ToString()[..8]}";

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: actorMarker
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId: null,
			seededAction,
			details: unknownActorMarker
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: [seededAction],
			unknownActor: true
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var content = await response.Content
			.ReadAsStringAsync();
		content.Should().Contain(unknownActorMarker);
		content.Should().NotContain(actorMarker);
	}

	[Fact]
	public async Task
	ItShouldApplyTheSearchFilterToExport() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);
		var seededAction = AuthAuditActions.Auth.Login.Succeeded;
		var searchMarker =
			$"203.0.113.{Random.Shared.Next(1, 254)}";
		var matchMarker =
			$"match-row-{Guid.NewGuid().ToString()[..8]}";
		var otherMarker =
			$"other-row-{Guid.NewGuid().ToString()[..8]}";

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: matchMarker,
			ipAddress: searchMarker
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: otherMarker,
			ipAddress: "198.51.100.1"
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: [seededAction],
			search: searchMarker
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var content = await response.Content
			.ReadAsStringAsync();
		content.Should().Contain(matchMarker);
		content.Should().NotContain(otherMarker);
	}

	[Fact]
	public async Task
	ItShouldNeutralizeFormulaTriggerCharsWhenExportingCsv() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		// Use a real registered AuditAction so the multi-action
		// validator (which whitelists against AuditActionsRegistry)
		// accepts the filter. Per-row uniqueness comes from each
		// row's Details column.
		var seededAction = SystemNoticeAuditActions.System.Notice.Created;
		var rowMarker =
			$"row-marker-{Guid.NewGuid().ToString()[..8]}";

		// Seed logs with formula-trigger details
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: $"=1+1 {rowMarker}"
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: $"+cmd|'/C calc'!A0 {rowMarker}"
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: $"-1+1 {rowMarker}"
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: $"@SUM(A1:A10) {rowMarker}"
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory,
			userId,
			seededAction,
			details: $"\t=bypass {rowMarker}"
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: [seededAction]
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var content = await response.Content
			.ReadAsStringAsync();

		// All formula triggers must be prefixed
		// with a single quote
		content.Should().Contain($"'=1+1 {rowMarker}");
		content.Should().Contain(
			$"'+cmd|'/C calc'!A0 {rowMarker}"
		);
		content.Should().Contain($"'-1+1 {rowMarker}");
		content.Should().Contain($"'@SUM(A1:A10) {rowMarker}");
		content.Should().Contain($"'\t=bypass {rowMarker}");

		// Raw formula triggers must NOT appear
		// (without the single-quote prefix). Limit the
		// check to OUR seeded rows via rowMarker.
		var lines = content.Split('\n')
			.Where(l => l.Contains(rowMarker))
			.ToList();
		foreach (var line in lines) {
			// Details column should never start
			// a cell with a bare formula trigger
			line.Should().NotContain(",=");
			line.Should().NotContain(",+cmd");
			line.Should().NotContain(",-1+1");
			line.Should().NotContain(",@SUM");
		}
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenStartDateIsMalformed() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			startDate: "xyz"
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
	ItShouldReturn422WhenTargetIdIsNotValidGuid() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			targetId: "abc"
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
	ItShouldReturn422WithStartDateKeyWhenStartDateIsAfterEndDate() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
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
	ItShouldReturnUnauthorizedWithoutSession() {
		var url = AuditLogTestHelper.GetExportUrl(
			"csv"
		);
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

		var url = AuditLogTestHelper.GetExportUrl(
			"csv"
		);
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

		var url = AuditLogTestHelper.GetExportUrl(
			"csv"
		);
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
	ItShouldReturn400WhenExportExceedsLimit() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		// Seed more logs than the export limit.
		// The multi-action validator whitelists against
		// AuditActionsRegistry, so the filter has to be a
		// real action. Override the export max rows to a
		// small number so the seeded count exceeds it.
		var seededAction = SystemNoticeAuditActions.System.Notice.Deleted;
		for (var i = 0; i < 3; i++) {
			await AuditLogTestHelper
				.SeedAuditLogAsync(
					this._Fixture.Factory,
					userId,
					seededAction
				);
		}

		// Override the export max rows to 2 so that 3
		// (or more, if other tests share this action) rows
		// exceed the limit.
		var originalLimit = AppEnvironment.Instance
			.AUDIT_LOG_EXPORT_MAX_ROWS;
		ExportAuditLogsSpec._SetExportMaxRows(2);

		try {
			var url = AuditLogTestHelper.GetExportUrl(
				"csv",
				actions: [seededAction]
			);
			var request = new HttpRequestMessage(
				HttpMethod.Get, url
			).WithSessionToken(token);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.BadRequest);
			await response.ShouldBeProblemAsync(
				ResponseKeys.ExportRowLimitExceeded.Value
			);
		} finally {
			ExportAuditLogsSpec._SetExportMaxRows(originalLimit);
		}
	}

	[Fact]
	public async Task
	ItShouldExportRowsForMultipleActionsWhenActionsProvided() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var userId =
			await AuditLogTestHelper
				.GetUserIdByEmailAsync(
					this._Fixture.Factory,
					TestConstants.StaffAdminEmail
				);

		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory, userId,
			AuthAuditActions.Auth.Login.Succeeded
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory, userId,
			AuthAuditActions.Auth.Login.Failed
		);
		await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory, userId,
			InvitationAuditActions.Invitation.Created
		);

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: [
				AuthAuditActions.Auth.Login.Succeeded,
				AuthAuditActions.Auth.Login.Failed,
			]
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var body = await response.Content
			.ReadAsStringAsync();
		body.Should().Contain(AuthAuditActions.Auth.Login.Succeeded);
		body.Should().Contain(AuthAuditActions.Auth.Login.Failed);
		body.Should()
			.NotContain(InvitationAuditActions.Invitation.Created);
	}

	[Fact]
	public async Task
	ItShouldReturn422WhenExportActionsContainsUnknown() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var url = AuditLogTestHelper.GetExportUrl(
			"csv",
			actions: ["totally.fake"]
		);
		var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(token);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
	}

	/// <summary>
	/// Uses reflection on the auto-property backing
	/// field because AppEnvironment is a singleton
	/// with a get-only property. This will break if
	/// the property becomes a non-auto property -
	/// update the field name accordingly if that
	/// happens.
	/// </summary>
	private static void _SetExportMaxRows(int value) {
		var fieldName =
			$"<{nameof(
				AppEnvironment
					.AUDIT_LOG_EXPORT_MAX_ROWS
			)}>k__BackingField";
		var field = typeof(AppEnvironment)
			.GetField(
				fieldName,
				BindingFlags.Instance
				| BindingFlags.NonPublic
			);

		if (field is null) {
			throw new InvalidOperationException(
				$"Backing field '{fieldName}' not "
				+ "found. Has the property changed "
				+ "from an auto-property?"
			);
		}

		field.SetValue(
			AppEnvironment.Instance, value
		);
	}
}
