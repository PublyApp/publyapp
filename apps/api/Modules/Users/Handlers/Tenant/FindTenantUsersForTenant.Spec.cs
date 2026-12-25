using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

// Reads the shared seeded Acme/TechStart tenants; joins the Acme collection so
// it never races the classes that suspend or mutate them.
[Collection("AcmeTenantMutation")]
public sealed class FindTenantUsersForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindTenantUsersForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	private static string _Url(string query = "") {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Users.ForTenant.Root,
			Routes.Users.ForTenant.Find
		) + query;
	}

	private async Task<HttpResponseMessage> _GetAsync(
		string? token,
		Guid? tenantId,
		string query = ""
	) {
		using var request = new HttpRequestMessage(HttpMethod.Get, FindTenantUsersForTenantSpec._Url(query));
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		if (tenantId is { } id) {
			_ = request.WithTenantId(id);
		}
		return await this._Http.SendAsync(request);
	}

	[Fact]
	public async Task ItShouldListOnlyItsOwnTenantMembers() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?limit=100");

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<FindTenantUsersAsStaffResult>();
		Assert.NotNull(result);
		var emails = result.Data.Select(d => d.Email).ToList();
		emails.Should().Contain(TestConstants.AcmeAdminEmail);
		emails.Should().Contain(TestConstants.AcmeUserEmail);
		emails.Should().NotContain(TestConstants.TechStartAdminEmail);
	}

	[Fact]
	public async Task ItShouldReturnEachRoleWithItsIdNameAndKind() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Roster roles {Guid.NewGuid():N}");
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, [AppPermissions.Tenant.Members.VIEW.Key]);
		Guid memberAccountId, userId;
		await using (var db = this._Fixture.OpenDb()) {
			(userId, memberAccountId) = await db.Context.UserAccount
				.Where(a => a.TenantId == tenantId && a.User.Email == email)
				.Select(a => new ValueTuple<Guid, Guid>(a.UserId, a.GetRequiredId()))
				.SingleAsync();
			await FullAccessRoleTestHelper.AssignAsync(db.Context, memberAccountId, await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId));
		}
		var token = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._GetAsync(token, tenantId, "?limit=100");

		var result = await response.Content.ReadFromJsonAsync<FindTenantUsersAsStaffResult>();
		Assert.NotNull(result);
		var member = result.Data.Single(d => d.Id == userId);
		await using var check = this._Fixture.OpenDb();
		var expected = await (
			from link in check.Context.UserAccountRole
			join role in check.Context.Role on link.RoleId equals role.Id
			where link.UserAccountId == memberAccountId
			orderby role.Name
			select new TenantUserRoleData(role.GetRequiredId(), role.Name, role.IsDefault, role.IsFullAccess)
		).ToListAsync();
		expected.Should().HaveCount(2).And.Contain(r => r.IsFullAccess);
		member.RoleItems.Should().Equal(expected);
		member.Roles.Should().Equal(expected.Select(r => r.Name));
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
		await response.ShouldBeProblemAsync("forbidden");
	}

	[Fact]
	public async Task ItShouldReturnForbiddenForAMemberWithoutMembersView() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsync(
			TestConstants.AcmeUserEmail,
			TestConstants.SeedPassword
		);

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

	[Fact]
	public async Task ItShouldFilterItsOwnMembersByAccess() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var owners = await this._GetAsync(token, acmeId, "?limit=100&access=full_access");
		var ownerList = await owners.Content.ReadFromJsonAsync<FindTenantUsersAsStaffResult>();
		using var standard = await this._GetAsync(token, acmeId, "?limit=100&access=standard");
		var standardList = await standard.Content.ReadFromJsonAsync<FindTenantUsersAsStaffResult>();

		Assert.NotNull(ownerList);
		Assert.NotNull(standardList);
		ownerList.Data.Should().OnlyContain(d => d.IsFullAccess)
			.And.Contain(d => d.Email == TestConstants.AcmeAdminEmail)
			.And.NotContain(d => d.Email == TestConstants.AcmeUserEmail);
		standardList.Data.Should().OnlyContain(d => !d.IsFullAccess)
			.And.Contain(d => d.Email == TestConstants.AcmeUserEmail);
	}

	[Fact]
	public async Task ItShouldRejectAnUnknownAccessWithValidationProblem() {
		var acmeId = await TenantTestHelper.GetAcmeIdAsync(this._Http, this._AuthClient);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._GetAsync(token, acmeId, "?access=admin");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
	}
}
