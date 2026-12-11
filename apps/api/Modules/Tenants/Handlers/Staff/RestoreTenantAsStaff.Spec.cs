using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class RestoreTenantAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public RestoreTenantAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldRestoreDeletedTenantKeepingSuspendedStatusAndClearingDeletedAt() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenant = await this._SeedDeletedAsync("Restore Happy");

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<ApiResponse>();
		Assert.NotNull(result);
		result.Key.Should().Be("tenant-restored-success");

		var restored = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, tenant.TenantId);
		Assert.NotNull(restored);
		restored.IsDeleted.Should().BeFalse();
		restored.DeletedAt.Should().BeNull();
		restored.Status.Should().Be(TenantStatus.Suspended);
	}

	[Fact]
	public async Task
	ItShouldWriteRestoreAuditLogWithTenantName() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var actorUserId = await AuditLogTestHelper.GetUserIdByEmailAsync(
			this._Fixture.Factory,
			TestConstants.StaffAdminEmail
		);
		var tenant = await this._SeedDeletedAsync("Restore Audit");
		var startedAt = DateTime.UtcNow;

		using var response = await this._SendAsync(staffToken, tenant.TenantId);
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var logs = await TenantBulkActionSpecSupport.GetAuditLogsAsync(
			this._Fixture,
			TenantAuditActions.Tenant.Restored,
			actorUserId,
			startedAt
		);
		var log = logs.Should().ContainSingle(l => l.TargetId == tenant.TenantId).Subject;
		log.Details.Should().Contain(tenant.Name);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWhenTenantIsNotDeleted() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenant = await TenantBulkActionSpecSupport.SeedTenantAsync(
			this._Fixture,
			"Restore Not Deleted",
			TenantStatus.Suspended
		);

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("tenant-not-deleted-cannot-restore");
	}

	[Fact]
	public async Task
	ItShouldReturnNotFoundForUnknownTenant() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._SendAsync(staffToken, Guid.NewGuid());

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestForMalformedId() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var url = TenantTestHelper.GetRestoreUrl("not-a-guid");

		using var response = await this._Http.SendAsync(
			new HttpRequestMessage(HttpMethod.Post, url)
				.WithSessionToken(staffToken)
		);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("malformed-id");
	}

	[Fact]
	public async Task
	ItShouldResolveConcurrentDoubleRestoreToOneSuccessAndOneTypedRefusal() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenant = await this._SeedDeletedAsync("Restore Race");

		var responses = await Task.WhenAll(
			this._SendAsync(staffToken, tenant.TenantId),
			this._SendAsync(staffToken, tenant.TenantId)
		);
		try {
			responses.Select(r => r.StatusCode).Should().BeEquivalentTo([
				HttpStatusCode.OK,
				HttpStatusCode.BadRequest,
			]);
			var loser = responses.Single(r => r.StatusCode == HttpStatusCode.BadRequest);
			await loser.ShouldBeProblemAsync("tenant-not-deleted-cannot-restore");
		} finally {
			foreach (var response in responses) {
				response.Dispose();
			}
		}
	}

	[Fact]
	public async Task
	ItShouldAllowStaffWithOnlyRestorePermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"restore-permitted",
				AppPermissions.Staff.Tenants.RESTORE.Key
			);
		var tenant = await this._SeedDeletedAsync("Restore Permitted");

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithoutPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"restore-no-permission"
			);
		var tenant = await this._SeedDeletedAsync("Restore Forbidden");

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		var stillDeleted = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, tenant.TenantId);
		Assert.NotNull(stillDeleted);
		stillDeleted.IsDeleted.Should().BeTrue();
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithOnlyDeletePermission() {
		var staffToken = await TenantBulkActionSpecSupport
			.CreateStaffUserTokenWithPermissionAsync(
				this._Fixture,
				this._AuthClient,
				"restore-delete-only",
				AppPermissions.Staff.Tenants.DELETE.Key
			);
		var tenant = await this._SeedDeletedAsync("Restore Delete Only");

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnBadRequestWithKeyWhenLiveTenantOwnsTheCode() {
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenant = await TenantBulkActionSpecSupport
			.SeedDeletedTenantWithLiveCodeOwnerAsync(
				this._Fixture,
				"Restore Code Conflict"
			);

		using var response = await this._SendAsync(staffToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync("tenant-code-conflict-cannot-restore");
		var row = await TenantBulkActionSpecSupport
			.GetTenantIgnoringFiltersAsync(this._Fixture, tenant.TenantId);
		Assert.NotNull(row);
		row.IsDeleted.Should().BeTrue();
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForTenantUser() {
		var tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();
		var tenant = await this._SeedDeletedAsync("Restore Tenant User");

		using var response = await this._SendAsync(tenantToken, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWithoutSession() {
		var tenant = await this._SeedDeletedAsync("Restore Unauthorized");

		using var response = await this._SendAsync(null, tenant.TenantId);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	private Task<SeededTenantSnapshot> _SeedDeletedAsync(string namePrefix) {
		return TenantBulkActionSpecSupport.SeedDeletedTenantAsync(
			this._Fixture,
			namePrefix
		);
	}

	private Task<HttpResponseMessage> _SendAsync(
		string? sessionToken,
		Guid tenantId
	) {
		var request = new HttpRequestMessage(
			HttpMethod.Post,
			TenantTestHelper.GetRestoreUrl(tenantId.ToString())
		);
		if (sessionToken is not null) {
			_ = request.WithSessionToken(sessionToken);
		}

		return this._Http.SendAsync(request);
	}
}
