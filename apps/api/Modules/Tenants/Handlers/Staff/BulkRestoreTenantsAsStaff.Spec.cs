using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class BulkRestoreTenantsAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public BulkRestoreTenantsAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldRestoreDistinctTenantsAndWritePerTargetAuditLogs() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory,
			TestConstants.StaffAdminEmail
		);
		var first = await this._SeedDeletedAsync("Bulk Restore A");
		var second = await this._SeedDeletedAsync("Bulk Restore B");
		var startedAt = DateTime.UtcNow;

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { first.TenantId, first.TenantId, second.TenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<BulkTenantActionResponse>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(0);
		result.FailedItems.Should().BeEmpty();

		foreach (var tenant in new[] { first, second }) {
			var row = await TenantBulkActionSpecSupport
				.GetTenantIgnoringFiltersAsync(this._Fixture, tenant.TenantId);
			Assert.NotNull(row);
			row.IsDeleted.Should().BeFalse();
			row.DeletedAt.Should().BeNull();
			row.Status.Should().Be(TenantStatus.Suspended);
		}

		var auditLogs = await TenantBulkActionSpecSupport.GetAuditLogsAsync(
			this._Fixture,
			TenantAuditActions.Tenant.Bulk.Restored,
			actorUserId,
			startedAt
		);
		auditLogs.Select(l => l.TargetId).Should()
			.BeEquivalentTo([first.TenantId, second.TenantId]);
	}

	[Fact]
	public async Task
	ItShouldReturnPartialResultForNotDeletedAndMissingTenants() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory,
			TestConstants.StaffAdminEmail
		);
		var deleted = await this._SeedDeletedAsync("Bulk Restore Partial Deleted");
		var live = await TenantBulkActionSpecSupport.SeedTenantAsync(
			this._Fixture,
			"Bulk Restore Partial Live",
			TenantStatus.Suspended
		);
		var missingId = Guid.NewGuid();
		var startedAt = DateTime.UtcNow;

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { deleted.TenantId, live.TenantId, missingId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<BulkTenantActionResponse>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().Contain(item =>
			item.TenantId == live.TenantId && item.Error == "Tenant is not deleted" && item.ErrorKey == "tenant-not-deleted-cannot-restore");
		result.FailedItems.Should().Contain(item =>
			item.TenantId == missingId && item.Error == "Tenant not found" && item.ErrorKey == "tenant-not-found");

		var auditLogs = await TenantBulkActionSpecSupport.GetAuditLogsAsync(
			this._Fixture,
			TenantAuditActions.Tenant.Bulk.Restored,
			actorUserId,
			startedAt
		);
		auditLogs.Should().ContainSingle()
			.Which.TargetId.Should().Be(deleted.TenantId);
	}

	[Fact]
	public async Task
	ItShouldAllowStaffWithOnlyRestorePermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"bulk-restore",
				AppPermissions.Staff.Tenants.RESTORE.Key
			);
		var tenant = await this._SeedDeletedAsync("Bulk Restore Permitted");

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithoutPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"bulk-restore-no-permission"
			);
		var tenant = await this._SeedDeletedAsync("Bulk Restore Forbidden");

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithOnlyDeletePermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"bulk-restore-delete-only",
				AppPermissions.Staff.Tenants.DELETE.Key
			);
		var tenant = await this._SeedDeletedAsync("Bulk Restore Delete Only");

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReportCodeConflictPerItemWithoutFailingTheBatch() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var conflicted = await TenantBulkActionSpecSupport
			.SeedDeletedTenantWithLiveCodeOwnerAsync(
				this._Fixture,
				"Bulk Restore Code Conflict"
			);
		var fine = await this._SeedDeletedAsync("Bulk Restore Code Fine");

		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { conflicted.TenantId, fine.TenantId } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content
			.ReadFromJsonAsync<BulkTenantActionResponse>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(1);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == conflicted.TenantId
			&& item.Error == "Tenant identifier is already used by another tenant" && item.ErrorKey == "tenant-code-conflict-cannot-restore");
		var fineRow = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, fine.TenantId);
		Assert.NotNull(fineRow);
		fineRow.IsDeleted.Should().BeFalse();
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWithoutSession() {
		using var response = await this._Http.SendAsync(
			BulkRestoreTenantsAsStaffSpec._CreateRequest(
				sessionToken: null,
				body: new { tenantIds = new[] { Guid.NewGuid() } }
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Theory]
	[InlineData("""{}""")]
	[InlineData("""{ "tenantIds": [] }""")]
	[InlineData("""{ "tenantIds": ["not-a-guid"] }""")]
	public async Task
	ItShouldReturnUnprocessableEntityWhenBodyIsInvalid(string body) {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			TenantBulkActionSpecSupport.CreateRawJsonRequest(
				TenantBulkActionSpecSupport.GetBulkRestoreUrl(),
				staffToken,
				body
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should()
			.Be(ResponseKeys.RequestBodyValidationFailed.Value);
		problem.Errors.Keys.Should().Contain("TenantIds");
	}

	private static HttpRequestMessage _CreateRequest(
		string? sessionToken,
		object body
	) {
		return TenantBulkActionSpecSupport.CreateJsonRequest(
			TenantBulkActionSpecSupport.GetBulkRestoreUrl(),
			sessionToken,
			body
		);
	}

	private Task<SeededTenantSnapshot> _SeedDeletedAsync(string namePrefix) {
		return TenantBulkActionSpecSupport.SeedDeletedTenantAsync(
			this._Fixture,
			namePrefix
		);
	}
}
