using FluentAssertions;

using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.Testing.Fixtures;

using Xunit;

namespace PublyApp.Api.Lib.RateLimiting;

public sealed class EndpointRateLimitAssignmentsSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public EndpointRateLimitAssignmentsSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
	}

	[Theory]
	[InlineData(
		"GetVerificationLink",
		AnonymousAuthRateLimitPolicies.PerIp
	)]
	[InlineData(
		"CheckEmailVerificationToken",
		AnonymousAuthRateLimitPolicies.PerIp
	)]
	[InlineData(
		"CheckResetPasswordToken",
		AnonymousAuthRateLimitPolicies.PerIp
	)]
	[InlineData(
		"GetActiveSystemNotices",
		ApiRateLimitPolicies.AnonymousOther
	)]
	[InlineData(
		"ReceiveAggregatorWebhook",
		ApiRateLimitPolicies.AggregatorWebhook
	)]
	[InlineData(
		"GetUserAuthData",
		ApiRateLimitPolicies.AuthenticatedDefault
	)]
	[InlineData(
		"FindAuditLogs",
		ApiRateLimitPolicies.HeavySearchList
	)]
	[InlineData(
		"BulkDeleteStaffUsers",
		ApiRateLimitPolicies.BulkOperation
	)]
	[InlineData(
		"BulkRemoveTenantUsersAsStaff",
		ApiRateLimitPolicies.TenantBulkOperation
	)]
	[InlineData(
		"CreateStaffInvitation",
		ApiRateLimitPolicies.EmailOperation
	)]
	[InlineData(
		"CreateStaffRole",
		ApiRateLimitPolicies.EmailOperation
	)]
	[InlineData(
		"CreateInvitationForTenantAsStaff",
		ApiRateLimitPolicies.TenantEmailOperation
	)]
	[InlineData(
		"InviteTenantUserForTenant",
		ApiRateLimitPolicies.TenantEmailOperation
	)]
	[InlineData(
		"ResendInvitationForTenant",
		ApiRateLimitPolicies.TenantEmailOperation
	)]
	[InlineData(
		"ExportAuditLogs",
		ApiRateLimitPolicies.Export
	)]
	[InlineData(
		"ExportTenantUsersAsStaff",
		ApiRateLimitPolicies.TenantExport
	)]
	[InlineData(
		"CreateStaffUpload",
		ApiRateLimitPolicies.Upload
	)]
	[InlineData(
		"ChangeOwnPasswordForTenant",
		ApiRateLimitPolicies.CredentialChange
	)]
	[InlineData(
		"SaveAggregatorConnectionForTenant",
		ApiRateLimitPolicies.AggregatorSetup
	)]
	[InlineData(
		"TestAggregatorConnectionForTenant",
		ApiRateLimitPolicies.AggregatorSetup
	)]
	[InlineData(
		"ImportAggregatorAccountsForTenant",
		ApiRateLimitPolicies.AggregatorSetup
	)]
	[InlineData(
		"ListAggregatorAccountsForTenant",
		ApiRateLimitPolicies.AggregatorSetup
	)]
	[InlineData(
		"ResolveTenantRoleNamesAsStaff",
		ApiRateLimitPolicies.HeavySearchList
	)]
	[InlineData(
		"FindTenantRolesForTenant",
		ApiRateLimitPolicies.HeavySearchList
	)]
	[InlineData(
		"FindTenantPermissionCatalogForTenant",
		ApiRateLimitPolicies.HeavySearchList
	)]
	[InlineData(
		"FindTenantUsersForTenant",
		ApiRateLimitPolicies.HeavySearchList
	)]
	[InlineData(
		"FindInvitationsForTenant",
		ApiRateLimitPolicies.HeavySearchList
	)]
	public void ItShouldAssignTheApprovedPolicyToEachEndpointClass(
		string endpointName,
		string expectedPolicy
	) {
		var endpoint = this._GetRouteEndpoint(endpointName);
		var metadata = endpoint.Metadata
			.GetMetadata<EnableRateLimitingAttribute>();

		metadata.Should().NotBeNull();
		Assert.NotNull(metadata);
		metadata.PolicyName.Should().Be(expectedPolicy);
	}

	private RouteEndpoint _GetRouteEndpoint(
		string endpointName
	) {
		return this._Fixture.Factory.Services
			.GetRequiredService<EndpointDataSource>()
			.Endpoints
			.OfType<RouteEndpoint>()
			.Single(endpoint =>
				endpoint.Metadata
					.GetMetadata<IEndpointNameMetadata>()
					?.EndpointName == endpointName
			);
	}
}
