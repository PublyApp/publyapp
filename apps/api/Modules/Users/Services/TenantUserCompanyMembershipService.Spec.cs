using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Users.Services;

public sealed class TenantUserCompanyMembershipServiceSpec {
	[Fact]
	public async Task ItShouldCountDistinctSuccessesAndMapFailures() {
		var userId = Guid.NewGuid();
		var firstTenantId = Guid.NewGuid();
		var secondTenantId = Guid.NewGuid();
		var missingTenantId = Guid.NewGuid();
		var visitedTenantIds = new List<Guid>();

		var result = await TenantUserCompanyMembershipService
			.BulkOverTenantsAsync(
				userId,
				[firstTenantId, firstTenantId, secondTenantId, missingTenantId],
				operation: (tenantId, operationUserId, _) => {
					operationUserId.Should().Be(userId);
					visitedTenantIds.Add(tenantId);

					return Task.FromResult<string?>(
						tenantId == missingTenantId
							? "Tenant not found"
							: null
					);
				},
				cancellationToken: CancellationToken.None
			);

		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(1);
		result.FailedItems.Should().ContainSingle();
		result.FailedItems.Single().TenantId.Should().Be(missingTenantId);
		result.FailedItems.Single().Error.Should().Be("Tenant not found");
		visitedTenantIds.Should().Equal(
			firstTenantId,
			secondTenantId,
			missingTenantId
		);
	}

	[Fact]
	public async Task ItShouldReturnZeroResultWithoutCallingOperationForNoTenants() {
		var operationCalled = false;

		var result = await TenantUserCompanyMembershipService
			.BulkOverTenantsAsync(
				Guid.NewGuid(),
				[],
				operation: (_, _, _) => {
					operationCalled = true;
					return Task.FromResult<string?>(null);
				},
				cancellationToken: CancellationToken.None
			);

		operationCalled.Should().BeFalse();
		result.SucceededCount.Should().Be(0);
		result.FailedCount.Should().Be(0);
		result.FailedItems.Should().BeEmpty();
	}
}
