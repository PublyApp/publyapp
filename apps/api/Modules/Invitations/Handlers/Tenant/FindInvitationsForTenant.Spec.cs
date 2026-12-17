using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

[Collection("AcmeTenantMutation")]
public sealed class FindInvitationsForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindInvitationsForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _Url(string query = "") {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Invitations.ForTenant.Root,
			Routes.Invitations.ForTenant.Find
		) + query;
	}

	private async Task<HttpResponseMessage> _GetAsync(string? token, Guid tenantId, string query = "") {
		using var request = new HttpRequestMessage(HttpMethod.Get, FindInvitationsForTenantSpec._Url(query));
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		return await this._Http.SendAsync(request.WithTenantId(tenantId));
	}

	private async Task _SeedAsync(Guid tenantId, string email, InvitationStatus status) {
		_ = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture,
			tenantId,
			email: email,
			status: status
		);
	}

	[Fact]
	public async Task ItShouldDefaultToPendingInvitationsWhenStatusIsOmitted() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var techStartId = await TenantTestHelper.GetTechStartIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		var pending = $"pending-{Guid.NewGuid():N}@example.com";
		var accepted = $"accepted-{Guid.NewGuid():N}@example.com";
		var otherTenant = $"other-tenant-{Guid.NewGuid():N}@example.com";
		await this._SeedAsync(acmeId, pending, InvitationStatus.Pending);
		await this._SeedAsync(acmeId, accepted, InvitationStatus.Accepted);
		await this._SeedAsync(techStartId, otherTenant, InvitationStatus.Pending);

		using var response = await this._GetAsync(token, acmeId, "?limit=100");

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<FindInvitationsForTenantAsStaffResult>();
		Assert.NotNull(result);
		var emails = result.Data.Select(d => d.Email).ToList();
		emails.Should().Contain(pending);
		emails.Should().NotContain(accepted);
		emails.Should().NotContain(otherTenant);

		using var explicitResponse = await this._GetAsync(token, acmeId, "?limit=100&status=accepted");
		var explicitResult = await explicitResponse.Content.ReadFromJsonAsync<FindInvitationsForTenantAsStaffResult>();
		Assert.NotNull(explicitResult);
		explicitResult.Data.Select(d => d.Email).Should().Contain(accepted).And.NotContain(pending);
	}

	[Fact]
	public async Task ItShouldTellTheKindOfEachRoleOfAnInvitation() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		Guid ownerRoleId;
		await using (var db = this._Fixture.OpenDb()) {
			ownerRoleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, acmeId);
		}
		var defaultRoleId = (await RoleTestHelper.GetOrCreateDefaultTenantRoleAsync(this._Fixture, acmeId)).GetRequiredId();
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture,
			acmeId,
			roleIds: [ownerRoleId, defaultRoleId]
		);

		using var response = await this._GetAsync(token, acmeId, "?limit=100");

		var result = await response.Content.ReadFromJsonAsync<FindInvitationsForTenantAsStaffResult>();
		Assert.NotNull(result);
		var roles = result.Data.Single(d => d.Id == invitationId).Roles;
		var (owner, other) = (roles.Single(r => r.Id == ownerRoleId), roles.Single(r => r.Id == defaultRoleId));
		(owner.IsFullAccess, owner.IsDefault).Should().Be((true, false));
		(other.IsFullAccess, other.IsDefault).Should().Be((false, true));
	}

	[Fact]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var techStartToken = await this._AuthClient.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);

		using var response = await this._GetAsync(techStartToken, acmeId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForAMemberWithoutInvitationsView() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsync(TestConstants.AcmeUserEmail, TestConstants.SeedPassword);

		using var response = await this._GetAsync(token, acmeId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);

		using var response = await this._GetAsync(null, acmeId);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task ItShouldRejectAMalformedCursorWithBadRequest() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?cursor=not-a-guid");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Fact]
	public async Task ItShouldRejectAnUnknownSortIdWithBadRequest() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?sort_id=not_real");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.BadRequest);
	}

	[Fact]
	public async Task ItShouldRejectAnUnknownStatusWithValidationProblem() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?status=bogus");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}
}
