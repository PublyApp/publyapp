using FluentAssertions;

using Microsoft.Extensions.Diagnostics.HealthChecks;

using Xunit;

namespace PublyApp.Api.Infrastructure.Health;

/// <summary>The public health vocabulary is an allow-list: anything else reads as the generic summary (#2037).</summary>
public sealed class HealthCheckMessagesSpec {
	[Theory]
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Healthy, HealthCheckMessages.ApplicationReady, HealthCheckMessages.ApplicationReadinessName)]
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.DatabaseUnreachable, HealthCheckMessages.ApplicationReadinessName)]
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.ApplicationNotReady, HealthCheckMessages.ApplicationReadinessName)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Healthy, HealthCheckMessages.ScheduledPublicationsBeingSent, HealthCheckMessages.PublicationDeliveryName)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.DatabaseUnreachable, HealthCheckMessages.PublicationDeliveryName)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.ScheduledPublicationsNotBeingSent, HealthCheckMessages.PublicationDeliveryName)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.ScheduledPublicationsCouldNotBeSent, HealthCheckMessages.PublicationDeliveryName)]
	public void ItShouldPassOnlyTheKnownDescriptionOfAKnownCheckAndStatus(
		string registration, HealthStatus status, string description, string expectedName
	) {
		var summary = HealthCheckMessages.GetPublicSummary(registration, status, description);

		summary.Name.Should().Be(expectedName);
		summary.Description.Should().Be(description);
	}

	[Theory]
	// Unknown registration, even with a known description.
	[InlineData("other", HealthStatus.Healthy, HealthCheckMessages.ApplicationReady)]
	// Known registration and description, wrong status.
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Unhealthy, HealthCheckMessages.ApplicationReady)]
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Healthy, HealthCheckMessages.ApplicationNotReady)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Degraded, HealthCheckMessages.ScheduledPublicationsNotBeingSent)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Healthy, HealthCheckMessages.DatabaseUnreachable)]
	// A description that belongs to the other check, a free-text one, and none at all.
	[InlineData(HealthCheckMessages.DatabaseMigrationRegistrationName, HealthStatus.Healthy, HealthCheckMessages.ScheduledPublicationsBeingSent)]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Unhealthy, "relation \"jobs\" does not exist")]
	[InlineData(HealthCheckMessages.JobQueueDrainRegistrationName, HealthStatus.Healthy, null)]
	public void ItShouldFallBackToTheGenericSummaryForAnythingElse(
		string registration, HealthStatus status, string? description
	) {
		var summary = HealthCheckMessages.GetPublicSummary(registration, status, description);

		summary.Name.Should().Be(HealthCheckMessages.GenericHealthName);
		summary.Description.Should().Be(HealthCheckMessages.GenericHealthStatusUnavailable);
	}
}
