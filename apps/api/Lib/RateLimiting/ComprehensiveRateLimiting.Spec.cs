using System.Net;

using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

using AppRoutes = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.RateLimiting;

public sealed class ComprehensiveRateLimitingSpec
	: IClassFixture<ApiFixture> {
	private const int _LongWindowSeconds = 3_600;
	private readonly ApiFixture _Fixture;

	public ComprehensiveRateLimitingSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
	}

	[Theory]
	[InlineData("login")]
	[InlineData("register")]
	[InlineData("verify-email-request")]
	[InlineData("request-password-reset")]
	[InlineData("reset-password")]
	[InlineData("verification-link")]
	[InlineData("check-email-verification-token")]
	[InlineData("check-reset-password-token")]
	[InlineData("accept-invitation")]
	public async Task
	ItShouldLimitEveryAnonymousAuthFlowAtItsConfiguredCap(
		string flow
	) {
		await using var factory = this._CreateFactory(
			anonymousPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);

		using var firstRequest = ComprehensiveRateLimitingSpec._CreateAnonymousRequest(flow);
		using var firstResponse = await client.SendAsync(
			firstRequest
		);
		using var rejectedRequest = ComprehensiveRateLimitingSpec._CreateAnonymousRequest(flow);
		using var rejectedResponse = await client.SendAsync(
			rejectedRequest
		);

		firstResponse.StatusCode.Should()
			.NotBe(HttpStatusCode.TooManyRequests);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldLimitAuthenticatedSessionsIndependently() {
		await using var factory = this._CreateFactory(
			authenticatedPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var authClient = new TestAuthClient(client);
		var firstToken =
			await authClient.LoginAsStaffAdminAsync();
		var secondToken =
			await authClient.LoginAsStaffAdminAsync();

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			AppRoutes.Auth.GetUserAuthData,
			firstToken
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				AppRoutes.Auth.GetUserAuthData,
				firstToken
			);
		using var independentResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				AppRoutes.Auth.GetUserAuthData,
				secondToken
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
		independentResponse.StatusCode.Should()
			.Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldNotMultiplyAllowanceByRotatingForgedSessionTokens() {
		var sessionService =
			new RejectingSessionService();
		await using var factory = this._CreateFactory(
			globalPermitLimit: 100,
			authenticatedPermitLimit: 1,
			sessionService: sessionService
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			AppRoutes.Auth.GetUserAuthData,
			"first-forged-session-token"
		);
		using var rotatedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				AppRoutes.Auth.GetUserAuthData,
				"second-forged-session-token"
			);

		firstResponse.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rotatedResponse
		);
		sessionService.LookupCount.Should().Be(
			2,
			"the generous IP floor must admit both "
				+ "requests so the authenticated policy "
				+ "proves forged tokens share one bucket"
		);
	}

	[Fact]
	public async Task
	ItShouldEnforceTheTighterExportPolicyBeforeTheAuthenticatedDefault() {
		await using var factory = this._CreateFactory(
			authenticatedPermitLimit: 100,
			exportPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var exportUrl = AuditLogTestHelper.GetExportUrl(
			"csv"
		);

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			exportUrl,
			token
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				exportUrl,
				token
			);
		using var defaultPolicyResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				AppRoutes.Auth.GetUserAuthData,
				token
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
		defaultPolicyResponse.StatusCode.Should()
			.Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldCountEveryStaffRoleInvitationRecipient() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();

		using var weightedResponse =
			await ComprehensiveRateLimitingSpec._SendStaffRoleCreateAsync(
				client,
				token,
				[
					$"weighted-a-{Guid.NewGuid():N}@example.com",
					$"weighted-b-{Guid.NewGuid():N}@example.com",
				]
			);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendStaffRoleCreateAsync(
				client,
				token,
				[]
			);

		weightedResponse.StatusCode.Should()
			.Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldCountEveryTenantBulkInvitationRecipient() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 100,
			tenantEmailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				client,
				token,
				SeedConstants.Tenants.AcmeName
			);

		using var weightedResponse =
			await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
				client,
				token,
				tenantId,
				2
			);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
				client,
				token,
				tenantId,
				1
			);

		weightedResponse.StatusCode.Should()
			.Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldCountEveryStaffBulkInvitationRecipient() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var roleId = await ComprehensiveRateLimitingSpec._GetStaffRoleIdAsync(
			factory
		);

		using var weightedResponse =
			await ComprehensiveRateLimitingSpec._SendStaffBulkInvitationsAsync(
				client,
				token,
				roleId,
				[
					$"weighted-staff-a-{Guid.NewGuid():N}"
						+ "@example.com",
					$"weighted-staff-b-{Guid.NewGuid():N}"
						+ "@example.com",
				]
			);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendStaffBulkInvitationsAsync(
				client,
				token,
				roleId,
				[
					$"weighted-staff-c-{Guid.NewGuid():N}"
						+ "@example.com",
				]
			);

		weightedResponse.StatusCode.Should()
			.Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldCountEveryTenantCreationRecipient() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();

		using var weightedResponse =
			await ComprehensiveRateLimitingSpec._SendTenantCreateAsync(
				client,
				token,
				2
			);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendTenantCreateAsync(
				client,
				token,
				1
			);

		weightedResponse.StatusCode.Should()
			.Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldNotCreateOrEnqueueAboveTheRecipientCeiling() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var roleId = await ComprehensiveRateLimitingSpec._GetStaffRoleIdAsync(
			factory
		);
		var emails = new[] {
			$"over-cap-a-{Guid.NewGuid():N}@example.com",
			$"over-cap-b-{Guid.NewGuid():N}@example.com",
		};

		using var response =
			await ComprehensiveRateLimitingSpec._SendStaffBulkInvitationsAsync(
				client,
				token,
				roleId,
				emails
			);

		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(response);
		await using var scope =
			factory.Services.CreateAsyncScope();
		var dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();
		(await dbContext.Invitation.AnyAsync(
			invitation =>
				emails.Contains(invitation.Email)
		)).Should().BeFalse();
		(await dbContext.InvitationEmailOutbox.AnyAsync(
			outbox => emails.Contains(outbox.Email)
		)).Should().BeFalse();
	}

	[Fact]
	public async Task
	ItShouldApplyTheGlobalFloorToAnUnmappedHealthPrefix() {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		const string path = "/health/not-real";

		using var firstResponse = await client.GetAsync(path);
		using var rejectedResponse = await client.GetAsync(path);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldApplyTheGlobalFloorToCorsPreflightRequests() {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);

		using var firstRequest = ComprehensiveRateLimitingSpec._CreateCorsPreflightRequest();
		using var firstResponse = await client.SendAsync(
			firstRequest
		);
		using var rejectedRequest = ComprehensiveRateLimitingSpec._CreateCorsPreflightRequest();
		using var rejectedResponse = await client.SendAsync(
			rejectedRequest
		);

		firstResponse.StatusCode.Should()
			.Be(HttpStatusCode.NoContent);
		ComprehensiveRateLimitingSpec._AssertCorsPreflightHeaders(firstResponse);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
		ComprehensiveRateLimitingSpec._AssertCorsPreflightHeaders(rejectedResponse);
	}

	[Fact]
	public async Task
	ItShouldExposeCorsHeadersOnRateLimitedResponses() {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		const string path = "/health/not-real";

		using var firstRequest = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Get,
			path
		);
		using var firstResponse = await client.SendAsync(
			firstRequest
		);
		using var rejectedRequest = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Get,
			path
		);
		using var rejectedResponse = await client.SendAsync(
			rejectedRequest
		);

		firstResponse.StatusCode.Should()
			.Be(HttpStatusCode.NotFound);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
		ComprehensiveRateLimitingSpec._AssertCorsOrigin(rejectedResponse);
		ComprehensiveRateLimitingSpec._AssertRetryAfterIsCorsExposed(rejectedResponse);
	}

	[Fact]
	public async Task
	ItShouldNotExposeCorsOriginOnRateLimitedResponsesForDisallowedOrigins() {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		const string path = "/health/not-real";
		const string disallowedOrigin =
			"https://disallowed.example.com";

		using var firstRequest = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Get,
			path,
			disallowedOrigin
		);
		using var firstResponse = await client.SendAsync(
			firstRequest
		);
		using var rejectedRequest = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Get,
			path,
			disallowedOrigin
		);
		using var rejectedResponse = await client.SendAsync(
			rejectedRequest
		);

		firstResponse.StatusCode.Should()
			.Be(HttpStatusCode.NotFound);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
		rejectedResponse.Headers.Contains(
			"Access-Control-Allow-Origin"
		).Should().BeFalse();
	}

	[Fact]
	public async Task
	ItShouldExposeCorsHeadersOnOversizedEmailBodies() {
		await using var factory = this._CreateFactory();
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var padding = new string('x', 20_000);
		using var request = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Post,
			AppRoutes.Auth.Login
		);
		request.Content = JsonContent.Create(new {
			email = "oversized-cors@example.com",
			padding,
		});

		using var response = await client.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.RequestEntityTooLarge);
		ComprehensiveRateLimitingSpec._AssertCorsOrigin(response);
		await response.ShouldBeProblemAsync(ResponseKeys.RequestBodyValidationFailed);
	}

	[Fact]
	public async Task
	ItShouldExhaustAnonymousOtherThroughConfiguredOnRejected() {
		await using var factory = this._CreateFactory(
			anonymousOtherPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);

		using var firstResponse = await client.GetAsync(
			AppRoutes.SystemNotices.Anonymous.GetActive
		);
		using var rejectedResponse = await client.GetAsync(
			AppRoutes.SystemNotices.Anonymous.GetActive
		);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldLimitWebhookDeliveriesPerConnectionWithRetryAfter() {
		await using var factory = this._CreateFactory(
			anonymousOtherPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var id = Guid.NewGuid();
		var url = $"/webhooks/aggregators/zernio/{id}";

		using var first = await client.PostAsync(url, null);
		using var rejected = await client.PostAsync(url, null);
		using var sameIdOtherSpelling = await client.PostAsync(
			$"/webhooks/aggregators/zernio/{id:N}", null
		);
		using var otherConnection = await client.PostAsync(
			$"/webhooks/aggregators/zernio/{Guid.NewGuid()}", null
		);

		first.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(rejected);
		sameIdOtherSpelling.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);
		otherConnection.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task
	ItShouldExhaustTheHeavySearchPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			heavySearchPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var path = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Permissions.ForStaff.Root,
			AppRoutes.Permissions.ForStaff.Scopes.Root,
			AppRoutes.Permissions.ForStaff.Scopes.Staff
		);

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			path,
			token
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				path,
				token
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldExhaustTheBulkPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			bulkPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendBulkSuspendAsync(
			client,
			token
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendBulkSuspendAsync(
				client,
				token
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldExhaustTheTenantBulkPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			tenantBulkPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				client,
				token,
				SeedConstants.Tenants.AcmeName
			);

		using var firstResponse =
			await ComprehensiveRateLimitingSpec._SendTenantBulkRemoveAsync(
				client,
				token,
				tenantId
			);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendTenantBulkRemoveAsync(
				client,
				token,
				tenantId
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldExhaustTheTenantExportPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			tenantExportPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				client,
				token,
				SeedConstants.Tenants.AcmeName
			);
		var path = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Users.ForTenantAsStaff.ExportFn(
				tenantId.ToString("D")
			)
		);

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			path,
			token
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				path,
				token
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldNotSpendATenantBudgetWhenTheHeaderNamesATenantTheCallerDoesNotBelongTo() {
		await using var factory = this._CreateFactory(
			tenantEmailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var acmeId = await ComprehensiveRateLimitingSpec._GetAcmeIdAsync(
			client,
			auth
		);
		var forger = await auth.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);
		var member = await auth.LoginAsAcmeAdminAsync();

		// Exactly the tenant budget: unverified, these would empty it.
		for (var i = 0; i < 2; i++) {
			using var forged = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
				client,
				forger,
				acmeId
			);
			forged.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		}

		using var first = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			member,
			acmeId
		);
		using var second = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			member,
			acmeId
		);
		using var third = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			member,
			acmeId
		);

		first.StatusCode.Should().Be(HttpStatusCode.Created);
		second.StatusCode.Should().Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			third
		);
	}

	[Fact]
	public async Task
	ItShouldStillLimitACallerWhoForgesTheTenantHeader() {
		await using var factory = this._CreateFactory(
			emailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var acmeId = await ComprehensiveRateLimitingSpec._GetAcmeIdAsync(
			client,
			auth
		);
		var forger = await auth.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);

		using var first = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			forger,
			acmeId
		);
		using var second = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			forger,
			acmeId
		);
		using var third = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			forger,
			acmeId
		);

		first.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		second.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			third
		);
	}

	[Fact]
	public async Task
	ItShouldShareOneTenantBudgetBetweenTheRealMembers() {
		await using var factory = this._CreateFactory(
			tenantEmailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var acmeId = await ComprehensiveRateLimitingSpec._GetAcmeIdAsync(
			client,
			auth
		);
		var admin = await auth.LoginAsAcmeAdminAsync();
		var colleague = await auth.LoginAsync(
			TestConstants.AcmeUserEmail,
			TestConstants.SeedPassword
		);

		using var byAdmin = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			admin,
			acmeId
		);
		// The colleague may lack the invite permission: the request is still
		// counted against the tenant, because the caller is a real member.
		using var byColleague = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			colleague,
			acmeId
		);
		using var overBudget = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			admin,
			acmeId
		);

		byAdmin.StatusCode.Should().Be(HttpStatusCode.Created);
		byColleague.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			overBudget
		);
	}

	[Fact]
	public async Task
	ItShouldChargeTheTenantBudgetWhenAMemberRepeatsTheTenantHeader() {
		await using var factory = this._CreateFactory(
			tenantEmailPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var acmeId = await ComprehensiveRateLimitingSpec._GetAcmeIdAsync(
			client,
			auth
		);
		var member = await auth.LoginAsAcmeAdminAsync();

		// The auth filters read the first header value (Acme), so this request is
		// authorized and must spend Acme's budget, not an unverified private one.
		using var repeated = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			member,
			acmeId,
			secondHeaderValue: "not-a-tenant"
		);
		using var next = await ComprehensiveRateLimitingSpec._SendTenantInviteAsync(
			client,
			member,
			acmeId
		);

		repeated.StatusCode.Should().Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			next
		);
	}

	[Fact]
	public async Task
	ItShouldNotSpendATenantBudgetThroughAStaffRouteWithoutBeingStaff() {
		await using var factory = this._CreateFactory(
			tenantEmailPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var (staff, acmeId) = await auth.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var forger = await auth.LoginAsAcmeAdminAsync();

		// Exactly the tenant budget: unverified, these would empty it.
		for (var i = 0; i < 2; i++) {
			using var forged =
				await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
					client,
					forger,
					acmeId,
					1
				);
			forged.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		}

		using var first =
			await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
				client,
				staff,
				acmeId,
				1
			);
		using var second =
			await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
				client,
				staff,
				acmeId,
				1
			);
		using var third =
			await ComprehensiveRateLimitingSpec._SendTenantBulkInvitationsAsync(
				client,
				staff,
				acmeId,
				1
			);

		first.StatusCode.Should().Be(HttpStatusCode.OK);
		second.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			third
		);
	}

	[Fact]
	public async Task
	ItShouldExhaustTheUploadPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			uploadPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendUploadAsync(
			client,
			token
		);
		using var rejectedResponse = await ComprehensiveRateLimitingSpec._SendUploadAsync(
			client,
			token
		);

		firstResponse.StatusCode.Should()
			.Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldKeepTheGlobalFloorAdditiveOnNamedPolicies() {
		var token = await new TestAuthClient(
			this._Fixture.HttpClient
		).LoginAsStaffAdminAsync();
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1,
			heavySearchPermitLimit: 100
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var path = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Permissions.ForStaff.Root,
			AppRoutes.Permissions.ForStaff.Scopes.Root,
			AppRoutes.Permissions.ForStaff.Scopes.Staff
		);

		using var firstResponse = await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
			client,
			path,
			token
		);
		using var rejectedResponse =
			await ComprehensiveRateLimitingSpec._SendAuthenticatedAsync(
				client,
				path,
				token
			);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(
			rejectedResponse
		);
	}

	[Fact]
	public async Task
	ItShouldExcludeFilesFromTheGlobalFloorThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var path = $"/files/not-found-{Guid.NewGuid():N}.png";

		for (var requestNumber = 0; requestNumber < 10; requestNumber++) {
			using var response = await client.GetAsync(path);
			response.StatusCode.Should().Be(
				HttpStatusCode.NotFound,
				$"file request {requestNumber + 1} should be exempt"
			);
		}
	}

	[Theory]
	[InlineData("/health")]
	[InlineData("/health/live")]
	[InlineData("/health/ready")]
	[InlineData("/health/drain")]
	public async Task
	ItShouldNeverLimitHealthEndpointBursts(
		string path
	) {
		await using var factory = this._CreateFactory(
			globalPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);

		for (var requestNumber = 0; requestNumber < 10; requestNumber++) {
			using var response = await client.GetAsync(path);
			response.StatusCode.Should().Be(
				HttpStatusCode.OK,
				$"health request {requestNumber + 1} should be exempt"
			);
		}
	}

	private WebApplicationFactory<Program> _CreateFactory(
		int globalPermitLimit = 100,
		int anonymousPermitLimit = 100,
		int anonymousOtherPermitLimit = 100,
		int authenticatedPermitLimit = 100,
		int exportPermitLimit = 100,
		int tenantExportPermitLimit = 100,
		int emailPermitLimit = 100,
		int tenantEmailPermitLimit = 100,
		int heavySearchPermitLimit = 100,
		int bulkPermitLimit = 100,
		int tenantBulkPermitLimit = 100,
		int uploadPermitLimit = 100,
		int socialConnectPermitLimit = 100,
		int aggregatorSetupPermitLimit = 100,
		// A5 (#636): generous by default so only specs that target SystemJobTrigger
		// explicitly exercise its limits.
		int systemJobTriggerPermitLimit = 1000,
		int credentialChangePermitLimit = 1000,
		ISessionService? sessionService = null
	) {
		var anonymousSettings =
			new AnonymousAuthRateLimitSettings(
				PerIp: new RateLimitWindowSettings(
					anonymousPermitLimit,
					ComprehensiveRateLimitingSpec._LongWindowSeconds
				),
				PerEmail: new RateLimitWindowSettings(
					anonymousPermitLimit,
					ComprehensiveRateLimitingSpec._LongWindowSeconds
				),
				PasswordResetPerEmail:
					new RateLimitWindowSettings(
						anonymousPermitLimit,
						ComprehensiveRateLimitingSpec._LongWindowSeconds
					)
			);
		var apiSettings = new ApiRateLimitSettings(
			Global: new RateLimitWindowSettings(
				globalPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			AnonymousOther: new RateLimitWindowSettings(
				anonymousOtherPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			Authenticated: new RateLimitWindowSettings(
				authenticatedPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			HeavySearch: new RateLimitWindowSettings(
				heavySearchPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			Bulk: new RateLimitWindowSettings(
				bulkPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			TenantBulk: new RateLimitWindowSettings(
				tenantBulkPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			Email: new RateLimitWindowSettings(
				emailPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			TenantEmail: new RateLimitWindowSettings(
				tenantEmailPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			Export: new RateLimitWindowSettings(
				exportPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			TenantExport: new RateLimitWindowSettings(
				tenantExportPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			Upload: new RateLimitWindowSettings(
				uploadPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			SocialConnect: new RateLimitWindowSettings(
				socialConnectPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			AggregatorSetup: new RateLimitWindowSettings(
				aggregatorSetupPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			// A5 (#636): the trigger policy's own window; generous here so only
			// tests that target SystemJobTrigger explicitly exercise its limits.
			SystemJobTrigger: new RateLimitWindowSettings(
				systemJobTriggerPermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			),
			CredentialChange: new RateLimitWindowSettings(
				credentialChangePermitLimit,
				ComprehensiveRateLimitingSpec._LongWindowSeconds
			)
		);

		return this._Fixture.Factory.WithWebHostBuilder(
			builder => {
				builder.ConfigureServices(services => {
					services.RemoveAll<
						AnonymousAuthRateLimitSettings>();
					services.RemoveAll<ApiRateLimitSettings>();
					services.RemoveAll<IRateLimitCounterStore>();
					services.AddSingleton(anonymousSettings);
					services.AddSingleton(apiSettings);
					// Fresh per-process counters so the long-window budgets in
					// these tests are never shared with other hosts
					// (pre-#953 semantics).
					services.AddSingleton<IRateLimitCounterStore>(
						new MemoryRateLimitCounterAdapter()
					);
					if (sessionService is not null) {
						services.RemoveAll<ISessionService>();
						services.AddSingleton(sessionService);
					}
				});
			}
		);
	}

	private static HttpClient _CreateClient(
		WebApplicationFactory<Program> factory
	) {
		return factory.CreateClient(
			new WebApplicationFactoryClientOptions {
				HandleCookies = false,
			}
		);
	}

	private static HttpRequestMessage
		_CreateCorsPreflightRequest() {
		var request = ComprehensiveRateLimitingSpec._CreateCorsRequest(
			HttpMethod.Options,
			AppRoutes.Auth.Login
		);
		request.Headers.TryAddWithoutValidation(
			"Access-Control-Request-Method",
			"POST"
		);
		return request;
	}

	[Fact]
	public async Task
		ItShouldExhaustTheSocialConnectPolicyThroughHttpRequests() {
		await using var factory = this._CreateFactory(
			socialConnectPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		// Connect is a TENANT route: staff sessions are refused there outright
		// (staff/tenant mutual exclusivity), so authenticate as the seeded Acme
		// admin like the social-account specs do.
		var token = await new TestAuthClient(client)
			.LoginAsync(
				TestConstants.AcmeAdminEmail,
				TestConstants.SeedPassword
			);
		var staffToken = await new TestAuthClient(client)
			.LoginAsStaffAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				client,
				staffToken,
				SeedConstants.Tenants.AcmeName
			);

		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.SocialAccounts.ForTenant.Root,
				AppRoutes.SocialAccounts.ForTenant.Connect
			)
		).WithSessionToken(token).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			identifier = "rate-limit-spec.example.com",
			appPassword = "rate-limit-spec-app-password",
		});
		using var firstResponse = await client.SendAsync(request);

		using var rejectedRequest = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.SocialAccounts.ForTenant.Root,
				AppRoutes.SocialAccounts.ForTenant.Connect
			)
		).WithSessionToken(token).WithTenantId(tenantId);
		rejectedRequest.Content = JsonContent.Create(new {
			identifier = "rate-limit-spec-2.example.com",
			appPassword = "rate-limit-spec-app-password",
		});
		using var rejectedResponse =
			await client.SendAsync(rejectedRequest);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.Created);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(rejectedResponse);
	}

	[Fact]
	public async Task
		ItShouldStopAnAggregatorSetupBurstWithRetryAfterAndLeaveNativeConnectAlone() {
		await using var factory = this._CreateFactory(
			socialConnectPermitLimit: 1,
			aggregatorSetupPermitLimit: 2
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var token = await new TestAuthClient(client)
			.LoginAsync(
				TestConstants.AcmeAdminEmail,
				TestConstants.SeedPassword
			);
		var tenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			client,
			await new TestAuthClient(client).LoginAsStaffAdminAsync(),
			SeedConstants.Tenants.AcmeName
		);

		// The limiter runs before the handler: any answer but 429 spent one permit.
		using var first = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, token, tenantId);
		using var second = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, token, tenantId);
		using var rejected = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, token, tenantId);
		// The native connection keeps its own budget (1 here): still untouched.
		using var nativeRequest = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.SocialAccounts.ForTenant.Root,
				AppRoutes.SocialAccounts.ForTenant.Connect
			)
		).WithSessionToken(token).WithTenantId(tenantId);
		nativeRequest.Content = JsonContent.Create(new {
			identifier = "rate-limit-spec.example.com",
			appPassword = "rate-limit-spec-app-password",
		});
		using var native = await client.SendAsync(nativeRequest);

		first.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
		second.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(rejected);
		native.StatusCode.Should().Be(HttpStatusCode.Created);
	}

	[Fact]
	public async Task
		ItShouldShareTheAggregatorSetupBudgetAcrossSessionsOfOneUserOnly() {
		await using var factory = this._CreateFactory(
			aggregatorSetupPermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		var firstSession = await auth.LoginAsync(
			TestConstants.AcmeAdminEmail,
			TestConstants.SeedPassword
		);
		var secondSession = await auth.LoginAsync(
			TestConstants.AcmeAdminEmail,
			TestConstants.SeedPassword
		);
		var otherUser = await auth.LoginAsync(
			TestConstants.TechStartAdminEmail,
			TestConstants.SeedPassword
		);
		var staffToken = await auth.LoginAsStaffAdminAsync();
		var acmeId = await TenantTestHelper.GetTenantIdByNameAsync(
			client, staffToken, SeedConstants.Tenants.AcmeName
		);
		var techStartId = await TenantTestHelper.GetTenantIdByNameAsync(
			client, staffToken, SeedConstants.Tenants.TechStartName
		);

		using var first = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, firstSession, acmeId);
		using var sameUser = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, secondSession, acmeId);
		using var another = await ComprehensiveRateLimitingSpec._GetAggregatorAccountsAsync(client, otherUser, techStartId);

		first.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(sameUser);
		another.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
	}

	private static async Task<HttpResponseMessage> _GetAggregatorAccountsAsync(
		HttpClient client,
		string token,
		Guid tenantId
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			"/aggregators/zernio/accounts"
		).WithSessionToken(token).WithTenantId(tenantId);
		return await client.SendAsync(request);
	}

	[Fact]
	public async Task
		ItShouldExhaustTheCredentialChangePolicyPerUserAcrossSessions() {
		await using var factory = this._CreateFactory(
			credentialChangePermitLimit: 1
		);
		using var client = ComprehensiveRateLimitingSpec._CreateClient(factory);
		var auth = new TestAuthClient(client);
		// Two sessions of the same user share ONE credential budget: a second
		// session must not buy extra guesses at the current password.
		var firstSession = await auth.LoginAsync(
			TestConstants.AcmeAdminEmail,
			TestConstants.SeedPassword
		);
		var secondSession = await auth.LoginAsync(
			TestConstants.AcmeAdminEmail,
			TestConstants.SeedPassword
		);
		var staffToken = await auth.LoginAsStaffAdminAsync();
		var tenantId =
			await TenantTestHelper.GetTenantIdByNameAsync(
				client,
				staffToken,
				SeedConstants.Tenants.AcmeName
			);

		// A wrong current password changes nothing, so the spec never mutates Acme.
		using var firstResponse = await ComprehensiveRateLimitingSpec._SendWrongPasswordChangeAsync(
			client, firstSession, tenantId
		);
		using var rejectedResponse = await ComprehensiveRateLimitingSpec._SendWrongPasswordChangeAsync(
			client, secondSession, tenantId
		);

		firstResponse.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await ComprehensiveRateLimitingSpec._AssertRateLimitedResponseAsync(rejectedResponse);
	}

	private static async Task<HttpResponseMessage> _SendWrongPasswordChangeAsync(
		HttpClient client,
		string token,
		Guid tenantId
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Tenant.Root,
				AppRoutes.Account.ForTenant.Root,
				AppRoutes.Account.ForTenant.ChangePassword
			)
		).WithSessionToken(token).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			currentPassword = "definitely-not-the-password",
			newPassword = "Another-Valid-Passw0rd!",
		});
		return await client.SendAsync(request);
	}

	private static HttpRequestMessage _CreateCorsRequest(
		HttpMethod method,
		string path,
		string? origin = null
	) {
		var request = new HttpRequestMessage(method, path);
		request.Headers.TryAddWithoutValidation(
			"Origin",
			origin ?? AppEnvironment.Instance.FRONT_URL
		);
		return request;
	}

	private static HttpRequestMessage _CreateAnonymousRequest(
		string flow
	) {
		const string email = "comprehensive-limit@example.com";

		return flow switch {
			"login" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Auth.Login,
				new {
					email,
					password = "InvalidPassword1!",
				}
			),
			"register" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Auth.Register,
				new { email }
			),
			"verify-email-request" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Auth.VerifyEmailRequest,
				new { email }
			),
			"request-password-reset" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Auth.RequestPasswordReset,
				new { email }
			),
			"reset-password" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Auth.ResetPassword,
				new { }
			),
			"verification-link" => new HttpRequestMessage(
				HttpMethod.Get,
				AppRoutes.Auth.GetVerificationLink
			),
			"check-email-verification-token" =>
				new HttpRequestMessage(
					HttpMethod.Get,
					AppRoutes.Auth
						.CheckEmailVerificationToken
				),
			"check-reset-password-token" =>
				new HttpRequestMessage(
					HttpMethod.Get,
					AppRoutes.Auth.CheckResetPasswordToken
				),
			"accept-invitation" => ComprehensiveRateLimitingSpec._CreateJsonRequest(
				AppRoutes.Invitations.Anonymous
					.AcceptByTokenFn("invalid-token"),
				new { }
			),
			_ => throw new ArgumentOutOfRangeException(
				nameof(flow),
				flow,
				"Unknown anonymous auth flow"
			),
		};
	}

	private static HttpRequestMessage _CreateJsonRequest(
		string path,
		object body
	) {
		return new HttpRequestMessage(
			HttpMethod.Post,
			path
		) {
			Content = JsonContent.Create(body),
		};
	}

	private static async Task<HttpResponseMessage>
		_SendAuthenticatedAsync(
			HttpClient client,
			string path,
			string token
		) {
		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			path
		).WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendStaffRoleCreateAsync(
			HttpClient client,
			string token,
			IReadOnlyList<string> emails
		) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Roles.ForStaff.Root,
				AppRoutes.Roles.ForStaff.Create
			)
		) {
			Content = JsonContent.Create(new {
				name = $"Weighted Role {Guid.NewGuid():N}",
				description = (string?)null,
				permissions = new[] {
					AppPermissions.Staff.Roles
						.GET_FOR_STAFF.Key,
				},
				emails,
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<Guid>
		_GetStaffRoleIdAsync(
			WebApplicationFactory<Program> factory
		) {
		await using var scope =
			factory.Services.CreateAsyncScope();
		var dbContext = scope.ServiceProvider
			.GetRequiredService<AppDbContext>();
		var role = await dbContext.Role
			.FirstAsync(candidate =>
				candidate.Scope == RoleScope.Staff
			);
		return role.GetRequiredId();
	}

	private static async Task<HttpResponseMessage>
		_SendStaffBulkInvitationsAsync(
			HttpClient client,
			string token,
			Guid roleId,
			IReadOnlyList<string> emails
		) {
		var invitations = emails
			.Select(email => new {
				email,
				roleIds = new[] {
					roleId,
				},
			})
			.ToArray();
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Invitations.ForStaff.Root,
				AppRoutes.Invitations.ForStaff.BulkCreate
			)
		) {
			Content = JsonContent.Create(new {
				invitations,
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendTenantCreateAsync(
			HttpClient client,
			string token,
			int recipientCount
		) {
		var initialUsers = Enumerable
			.Range(0, recipientCount)
			.Select(_ => new {
				email =
					$"weighted-tenant-create-"
					+ $"{Guid.NewGuid():N}@example.com",
				role = "owner",
			})
			.ToArray();
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Tenants.ForStaff.Root,
				AppRoutes.Tenants.ForStaff.Create
			)
		) {
			Content = JsonContent.Create(new {
				name =
					$"Weighted Tenant {Guid.NewGuid():N}",
				maxUsers = recipientCount,
				initialUsers,
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendBulkSuspendAsync(
			HttpClient client,
			string token
		) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Users.ForStaff.Root,
				AppRoutes.Users.ForStaff.BulkSuspend
			)
		) {
			Content = JsonContent.Create(new {
				userIds = new[] {
					Guid.NewGuid(),
				},
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendTenantBulkRemoveAsync(
			HttpClient client,
			string token,
			Guid tenantId
		) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Users.ForTenantAsStaff
					.BulkRemoveFn(
						tenantId.ToString("D")
					)
			)
		) {
			Content = JsonContent.Create(new {
				userIds = new[] {
					Guid.NewGuid(),
				},
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendUploadAsync(
			HttpClient client,
			string token
		) {
		using var content = new MultipartFormDataContent();
		var fileContent = new ByteArrayContent([
			0x89, 0x50, 0x4E, 0x47,
			0x0D, 0x0A, 0x1A, 0x0A,
			0x00, 0x00, 0x00, 0x0D,
			0x00, 0x00,
		]);
		fileContent.Headers.ContentType =
			new System.Net.Http.Headers
				.MediaTypeHeaderValue("image/png");
		content.Add(fileContent, "file", "limit.png");
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Uploads.ForStaff.Root,
				AppRoutes.Uploads.ForStaff.Create
			)
		) {
			Content = content,
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task<Guid> _GetAcmeIdAsync(
		HttpClient client,
		TestAuthClient auth
	) {
		return await TenantTestHelper.GetTenantIdByNameAsync(
			client,
			await auth.LoginAsStaffAdminAsync(),
			SeedConstants.Tenants.AcmeName
		);
	}

	private static async Task<HttpResponseMessage>
		_SendTenantInviteAsync(
			HttpClient client,
			string token,
			Guid tenantId,
			string? secondHeaderValue = null
		) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Tenant.Root,
				AppRoutes.Users.ForTenant.Root,
				AppRoutes.Users.ForTenant.Invite
			)
		) {
			Content = JsonContent.Create(new {
				email =
					$"budget-{Guid.NewGuid():N}@example.com",
			}),
		}.WithSessionToken(token).WithTenantId(tenantId);
		if (secondHeaderValue is not null) {
			request.Headers.TryAddWithoutValidation(
				TestConstants.TenantIdHeader,
				secondHeaderValue
			);
		}

		return await client.SendAsync(request);
	}

	private static async Task<HttpResponseMessage>
		_SendTenantBulkInvitationsAsync(
			HttpClient client,
			string token,
			Guid tenantId,
			int recipientCount
		) {
		var invitations = Enumerable
			.Range(0, recipientCount)
			.Select(_ => new {
				email =
					$"weighted-tenant-{Guid.NewGuid():N}"
					+ "@example.com",
				roleIds = Array.Empty<string>(),
			})
			.ToArray();
		using var request = new HttpRequestMessage(
			HttpMethod.Post,
			PathUtils.Join(
				AppRoutes.Staff.Root,
				AppRoutes.Users.ForTenantAsStaff
					.BulkInviteFn(
						tenantId.ToString("D")
					)
			)
		) {
			Content = JsonContent.Create(new {
				invitations,
			}),
		}.WithSessionToken(token);
		return await client.SendAsync(request);
	}

	private static async Task
		_AssertRateLimitedResponseAsync(
			HttpResponseMessage response
		) {
		response.StatusCode.Should()
			.Be(HttpStatusCode.TooManyRequests);
		response.Content.Headers.ContentType?.MediaType
			.Should().Be("application/problem+json");

		var problem = await response.Content
			.ReadFromJsonAsync<AppProblemDetails>();
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.Status.Should().Be(
			StatusCodes.Status429TooManyRequests
		);
		problem.Title.Should().Be("Too Many Requests");
		problem.TranslationKey.Should().Be(
			ResponseKeys.TooManyRequests
		);
		problem.Extensions.Should().ContainKey("traceId");

		response.Headers.TryGetValues(
			"Retry-After",
			out var retryAfterValues
		).Should().BeTrue();
		var retryAfter = retryAfterValues?.Single();
		int.TryParse(
			retryAfter,
			out var retryAfterSeconds
		).Should().BeTrue();
		retryAfterSeconds.Should().BeGreaterThan(0);
	}

	private static void _AssertCorsOrigin(
		HttpResponseMessage response
	) {
		response.Headers.TryGetValues(
			"Access-Control-Allow-Origin",
			out var values
		).Should().BeTrue();
		values.Should().ContainSingle()
			.Which.Should().Be(
				AppEnvironment.Instance.FRONT_URL
			);
	}

	private static void _AssertRetryAfterIsCorsExposed(
		HttpResponseMessage response
	) {
		response.Headers.TryGetValues(
			"Access-Control-Expose-Headers",
			out var values
		).Should().BeTrue();
		values.Should().ContainSingle()
			.Which.Split(
				',',
				StringSplitOptions.TrimEntries
			).Should().Contain("Retry-After");
	}

	private static void _AssertCorsPreflightHeaders(
		HttpResponseMessage response
	) {
		ComprehensiveRateLimitingSpec._AssertCorsOrigin(response);
		response.Headers.TryGetValues(
			"Access-Control-Allow-Methods",
			out var values
		).Should().BeTrue();
		values.Should().ContainSingle()
			.Which.Split(
				',',
				StringSplitOptions.TrimEntries
			).Should().Contain("POST");
	}

	private sealed class RejectingSessionService
		: ISessionService {
		public int LookupCount { get; private set; }

		public Task<Session?> CreateSessionForVerifiedPasswordAsync(
			VerifiedPasswordSessionArgs args,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException();
		}

		public Task<Session> CreateSessionForUser(
			User user,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException();
		}

		public Task<SessionData?> GetSessionByToken(
			string token,
			CancellationToken cancellationToken = default
		) {
			this.LookupCount++;
			return Task.FromResult<SessionData?>(null);
		}

		public Task<bool> RevokeRegularSessionForTokenAsync(
			string token,
			CancellationToken cancellationToken = default
		) {
			throw new NotSupportedException();
		}
	}
}
