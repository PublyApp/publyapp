using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Entities;

public sealed class TenantSpec {
	[Theory]
	[InlineData(TenantStatus.Active, false, true)]
	[InlineData(TenantStatus.Active, true, false)]
	[InlineData(TenantStatus.Suspended, false, false)]
	[InlineData(TenantStatus.Pending, false, false)]
	public void ItShouldBeUsableOnlyWhenActiveAndNotDeleted(TenantStatus status, bool isDeleted, bool expected) {
		var tenant = new Tenant { Code = "acme", Name = "Acme", MaxUsers = 5, Status = status, IsDeleted = isDeleted };

		Tenant.IsUsable.Compile()(tenant).Should().Be(expected);
	}
}
