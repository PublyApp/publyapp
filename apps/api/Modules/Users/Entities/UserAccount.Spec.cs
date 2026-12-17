using FluentAssertions;

using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Entities;

public sealed class UserAccountSpec {
	private static UserAccount _Account(AccountStatus accountStatus, UserStatus userStatus, bool accountDeleted = false, bool userDeleted = false) {
		var user = new User {
			Email = "usable-rule@example.com",
			Password = "hashed-password",
			Status = userStatus,
			IsDeleted = userDeleted,
		};
		return new UserAccount {
			UserId = Guid.NewGuid(),
			User = user,
			Status = accountStatus,
			IsDeleted = accountDeleted,
		};
	}

	[Fact]
	public void ItShouldBeUsableWhenAccountAndUserAreActive() {
		var account = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active);

		UserAccount.IsUsable.Compile()(account).Should().BeTrue();
		account.IsUsableFor(account.User).Should().BeTrue();
	}

	[Theory]
	[InlineData(AccountStatus.Suspended, UserStatus.Active, false, false)]
	[InlineData(AccountStatus.Active, UserStatus.Suspended, false, false)]
	[InlineData(AccountStatus.Active, UserStatus.Active, false, true)]
	[InlineData(AccountStatus.Active, UserStatus.Active, true, false)]
	public void ItShouldNotBeUsableWhenAnyTermFails(AccountStatus accountStatus, UserStatus userStatus, bool accountDeleted, bool userDeleted) {
		var account = UserAccountSpec._Account(accountStatus, userStatus, accountDeleted, userDeleted);

		UserAccount.IsUsable.Compile()(account).Should().BeFalse();
		account.IsUsableFor(account.User).Should().BeFalse();
	}

	[Fact]
	public void ItShouldReadTheUserParameterNotTheNavigation() {
		var account = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active);
		var suspendedUser = new User { Email = "other@example.com", Password = "hashed-password", Status = UserStatus.Suspended };

		account.IsUsableFor(suspendedUser).Should().BeFalse();
		account.IsUsableFor(account.User).Should().BeTrue();
	}

	[Fact]
	public void ItShouldRequireALiveTenantMembershipToBeAUsableTenantMembership() {
		var staff = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active);
		staff.Scope = AccountScope.Staff;
		var member = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active);
		member.TenantId = Guid.NewGuid();

		new[] { staff, member }.AsQueryable().WhereUsableTenantMembership().Should().ContainSingle().Which.Should().BeSameAs(member);
	}

	[Fact]
	public void ItShouldMatchLiveTenantMembershipOnlyForUndeletedTenantScopedRows() {
		var member = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active);
		member.TenantId = Guid.NewGuid();
		var deleted = UserAccountSpec._Account(AccountStatus.Active, UserStatus.Active, accountDeleted: true);
		deleted.TenantId = Guid.NewGuid();

		UserAccount.IsLiveTenantMembership.Compile()(member).Should().BeTrue();
		UserAccount.IsLiveTenantMembership.Compile()(deleted).Should().BeFalse();
	}
}
