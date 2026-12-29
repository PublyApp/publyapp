using FluentAssertions;

using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.RateLimiting;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Utils;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// Wiring of the bulk tenant-role assign: POST only, permission metadata present, and the
/// tenant bulk rate limit (the policy of the module's other tenant bulk route).
/// </summary>
public sealed class BulkAssignTenantRoleUsersAsStaffArchitectureSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public BulkAssignTenantRoleUsersAsStaffArchitectureSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	private RouteEndpoint _GetEndpoint() {
		var path = PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForTenantAsStaff.Root,
			Routes.Roles.ForTenantAsStaff.Users.Assign
		);
		return this._Fixture.Factory.Services
			.GetRequiredService<EndpointDataSource>()
			.Endpoints
			.OfType<RouteEndpoint>()
			.Single(endpoint => endpoint.RoutePattern.RawText == path);
	}

	[Fact]
	public void ItShouldBePostOnlyWithPermissionMetadataAndTheTenantBulkRateLimit() {
		var endpoint = this._GetEndpoint();

		endpoint.Metadata.OfType<HttpMethodMetadata>()
			.SelectMany(metadata => metadata.HttpMethods)
			.Should().BeEquivalentTo(["POST"]);
		endpoint.Metadata.OfType<HasPermissionMetadata>().Should().NotBeEmpty();
		var policy = endpoint.Metadata.GetMetadata<EnableRateLimitingAttribute>();
		Assert.NotNull(policy);
		policy.PolicyName.Should().Be(ApiRateLimitPolicies.TenantBulkOperation);
	}
}
