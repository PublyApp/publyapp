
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

public sealed class BulkDeleteTenantsAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public BulkDeleteTenantsAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldDeleteDistinctTenantsAndWritePerTargetAuditLogs() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory,
			TestConstants.StaffAdminEmail
		);
		var firstTenant = await this._SeedTenantAsync(
			"Bulk Delete Suspended A",
			TenantStatus.Suspended
		);
		var secondTenant = await this._SeedTenantAsync(
			"Bulk Delete Suspended B",
			TenantStatus.Suspended
		);
		var startedAt = DateTime.UtcNow;

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new {
					tenantIds = new[] {
						firstTenant.TenantId,
						firstTenant.TenantId,
						secondTenant.TenantId,
					},
				}
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var result = await response.Content
			.ReadFromJsonAsync<BulkTenantActionResponse>();
		result.Should().NotBeNull();
		if (result is null) {
			throw new InvalidOperationException(
				"Bulk delete response was empty."
			);
		}
		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(0);
		result.FailedItems.Should().BeEmpty();

		await this._AssertTenantDeletedAsync(firstTenant.TenantId);
		await this._AssertTenantDeletedAsync(secondTenant.TenantId);

		var auditLogs = await TenantBulkActionSpecSupport.GetAuditLogsAsync(
			this._Fixture,
			TenantAuditActions.Tenant.Bulk.Deleted,
			actorUserId,
			startedAt
		);
		auditLogs.Should().HaveCount(2);
		auditLogs.Select(auditLog => auditLog.TargetId)
			.Should().BeEquivalentTo([
				firstTenant.TenantId,
				secondTenant.TenantId,
			]);
		auditLogs.Select(auditLog => auditLog.TargetId)
			.Should().NotContain(actorUserId);
		foreach (var auditLog in auditLogs) {
			TenantBulkActionSpecSupport.AssertAuditDetails(
				auditLog,
				expectedCount: 2,
				expectedFailedCount: 0
			);
		}
	}

	[Fact]
	public async Task
	ItShouldReturnPartialResultForNonDeletableTenants() {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var suspendedTenant = await this._SeedTenantAsync(
			"Bulk Delete Partial Suspended",
			TenantStatus.Suspended
		);
		var activeTenant = await this._SeedTenantAsync(
			"Bulk Delete Partial Active",
			TenantStatus.Active
		);
		var missingTenantId = Guid.NewGuid();
		var actorUserId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory,
			TestConstants.StaffAdminEmail
		);
		var startedAt = DateTime.UtcNow;

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new {
					tenantIds = new[] {
						suspendedTenant.TenantId,
						activeTenant.TenantId,
						missingTenantId,
					},
				}
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);

		var result = await response.Content
			.ReadFromJsonAsync<BulkTenantActionResponse>();
		result.Should().NotBeNull();
		if (result is null) {
			throw new InvalidOperationException(
				"Bulk delete response was empty."
			);
		}
		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().Contain(item =>
			item.TenantId == activeTenant.TenantId
			&& item.Error == "Tenant is not suspended" && item.ErrorKey == "tenant-not-suspended-cannot-delete"
		);
		result.FailedItems.Should().Contain(item =>
			item.TenantId == missingTenantId
			&& item.Error == "Tenant not found" && item.ErrorKey == "tenant-not-found"
		);

		await this._AssertTenantDeletedAsync(suspendedTenant.TenantId);
		await this._AssertTenantNotDeletedAsync(activeTenant.TenantId);

		var auditLogs = await TenantBulkActionSpecSupport.GetAuditLogsAsync(
			this._Fixture,
			TenantAuditActions.Tenant.Bulk.Deleted,
			actorUserId,
			startedAt
		);
		auditLogs.Should().ContainSingle();
		auditLogs.Single().TargetId.Should().Be(suspendedTenant.TenantId);
	}

	[Fact]
	public async Task
	ItShouldAllowPermissionedNonAdminStaffUserToBulkDelete() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"bulk-delete",
				AppPermissions.Staff.Tenants.DELETE.Key
			);
		var tenant = await this._SeedTenantAsync(
			"Bulk Delete Permissioned",
			TenantStatus.Suspended
		);

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWithoutSession() {
		var tenant = await this._SeedTenantAsync(
			"Bulk Delete Unauthorized",
			TenantStatus.Suspended
		);

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				sessionToken: null,
				body: new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForTenantUser() {
		var tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();
		var tenant = await this._SeedTenantAsync(
			"Bulk Delete Tenant User",
			TenantStatus.Suspended
		);

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				tenantToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithoutPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"bulk-delete-no-permission"
			);
		var tenant = await this._SeedTenantAsync(
			"Bulk Delete No Permission",
			TenantStatus.Suspended
		);

		using var response = await this._Http.SendAsync(
			BulkDeleteTenantsAsStaffSpec._CreateRequest(
				staffToken,
				new { tenantIds = new[] { tenant.TenantId } }
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Theory]
	[MemberData(nameof(BulkDeleteTenantsAsStaffSpec.InvalidBodies))]
	public async Task
	ItShouldReturnUnprocessableEntityWhenBodyIsInvalid(
		string body
	) {
		var staffToken =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			TenantBulkActionSpecSupport.CreateRawJsonRequest(
				TenantBulkActionSpecSupport.GetBulkDeleteUrl(),
				staffToken,
				body
			)
		);

		await BulkDeleteTenantsAsStaffSpec._AssertValidationProblemAsync(response);
	}

	public static TheoryData<string> InvalidBodies() {
		return new TheoryData<string> {
			"""{}""",
			"""{ "tenantIds": null }""",
			"""{ "tenantIds": "not-an-array" }""",
			"""{ "tenantIds": [] }""",
			"""{ "tenantIds": ["not-a-guid"] }""",
			$$"""
			{
				"tenantIds": [
					{{BulkTenantIdJsonFactory.CreateTooManyTenantIdsJson()}}
				]
			}
			""",
		};
	}

	private static HttpRequestMessage _CreateRequest(
		string? sessionToken,
		object body
	) {
		return TenantBulkActionSpecSupport.CreateJsonRequest(
			TenantBulkActionSpecSupport.GetBulkDeleteUrl(),
			sessionToken,
			body
		);
	}

	private Task<SeededTenantSnapshot> _SeedTenantAsync(
		string namePrefix,
		TenantStatus status
	) {
		return TenantBulkActionSpecSupport.SeedTenantAsync(
			this._Fixture,
			namePrefix,
			status
		);
	}

	private async Task _AssertTenantDeletedAsync(
		Guid tenantId
	) {
		var tenant = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, tenantId);
		tenant.Should().NotBeNull();
		if (tenant is null) {
			throw new InvalidOperationException(
				"Seeded tenant could not be loaded."
			);
		}

		tenant.IsDeleted.Should().BeTrue();
		tenant.DeletedAt.Should().NotBeNull();
		tenant.Status.Should().Be(TenantStatus.Suspended);
	}

	private async Task _AssertTenantNotDeletedAsync(
		Guid tenantId
	) {
		var tenant = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, tenantId);
		tenant.Should().NotBeNull();
		if (tenant is null) {
			throw new InvalidOperationException(
				"Seeded tenant could not be loaded."
			);
		}

		tenant.IsDeleted.Should().BeFalse();
		tenant.DeletedAt.Should().BeNull();
	}

	private static async Task _AssertValidationProblemAsync(
		HttpResponseMessage response
	) {
		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		if (problem is null) {
			throw new InvalidOperationException(
				"Validation problem response was empty."
			);
		}
		problem.TranslationKey.Should()
			.Be(ResponseKeys.RequestBodyValidationFailed.Value);
		problem.Errors.Keys.Should()
			.Contain("TenantIds");
	}
}
