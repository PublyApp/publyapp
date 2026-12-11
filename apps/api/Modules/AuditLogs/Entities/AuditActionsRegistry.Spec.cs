
using FluentAssertions;

using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Jobs.Audit;
using PublyApp.Api.Modules.Tenants.Audit;

using Xunit;

namespace PublyApp.Api.Modules.AuditLogs.Entities;

public sealed class AuditActionsRegistrySpec {
	[Fact]
	public void ItShouldExposeAllAuditActionConstantsSortedAlphabetically() {
		var all = AuditActionsRegistry.All;

		all.Should().Contain(AuthAuditActions.Auth.Login.Succeeded);
		all.Should().Contain(AuthAuditActions.Auth.Login.Failed);
		all.Should().Contain(InvitationAuditActions.Invitation.Created);
		all.Should().BeInAscendingOrder();
		all.Should().OnlyHaveUniqueItems();
	}

	[Theory]
	[InlineData("auth.login.succeeded")]
	[InlineData("invitation.created")]
	public void ItShouldReturnTrueWhenActionIsKnown(string action) {
		AuditActionsRegistry.IsKnown(action).Should().BeTrue();
	}

	[Theory]
	[InlineData("totally.fake")]
	[InlineData("")]
	[InlineData("AUTH.LOGIN.SUCCEEDED")]
	public void ItShouldReturnFalseWhenActionIsUnknown(string action) {
		// Audit action keys are exact persisted contract
		// values; case variants are intentionally rejected.
		AuditActionsRegistry.IsKnown(action).Should().BeFalse();
	}

	// #1485: tenant restore (plan #365, D3) adds the single and bulk restore keys.
	[Fact]
	public void ItShouldExposeTheTenantRestoreAuditActions() {
		TenantAuditActions.Tenant.Restored.Should().Be("tenant.restored");
		TenantAuditActions.Tenant.Bulk.Restored.Should().Be("tenant.bulk.restored");
		AuditActionsRegistry.All.Should().Contain("tenant.restored");
		AuditActionsRegistry.All.Should().Contain("tenant.bulk.restored");
	}

	// A5 (#636): DLQ requeue + system_job_definitions dashboard mutations land as
	// five new audit-action constants; this is the single failing-test file for
	// Task 1 step 1 of the A5 plan.
	[Fact]
	public void ItShouldExposeTheJobsA5AuditActions() {
		AuditActionsRegistry.All.Should().Contain(JobAuditActions.Job.DeadLetter.Requeued);
		AuditActionsRegistry.All.Should().Contain(JobAuditActions.Job.SystemJob.Enabled);
		AuditActionsRegistry.All.Should().Contain(JobAuditActions.Job.SystemJob.Disabled);
		AuditActionsRegistry.All.Should().Contain(JobAuditActions.Job.SystemJob.CronUpdated);
		AuditActionsRegistry.All.Should().Contain(JobAuditActions.Job.SystemJob.Triggered);
	}
}
