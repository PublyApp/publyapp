using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public sealed class SocialAccountSpec {
	private static readonly DateTime _Now = new(2026, 12, 10, 8, 0, 0, DateTimeKind.Utc);

	private static SocialAccount _Account(SocialAccountStatus status) {
		return new SocialAccount {
			TenantId = Guid.NewGuid(),
			ExternalAccountId = "did:plc:x",
			DisplayHandle = "x.example",
			ProtectedCredentials = "blob",
			Status = status,
			LastError = "old cause",
		};
	}

	[Theory]
	[InlineData(SocialAccountStatus.Active)]
	[InlineData(SocialAccountStatus.NeedsReconnect)]
	[InlineData(SocialAccountStatus.Revoked)]
	public void ItShouldMarkConnectedFromAnyStatus(SocialAccountStatus from) {
		var account = SocialAccountSpec._Account(from);

		account.MarkConnected(SocialCredentialType.OAuth, "blob2", SocialAccountSpec._Now);

		account.Status.Should().Be(SocialAccountStatus.Active);
		account.CredentialType.Should().Be(SocialCredentialType.OAuth);
		account.ProtectedCredentials.Should().Be("blob2");
		account.LastError.Should().BeNull();
		account.LastSuccessAt.Should().Be(SocialAccountSpec._Now);
	}

	[Theory]
	[InlineData(SocialAccountStatus.Active)]
	[InlineData(SocialAccountStatus.NeedsReconnect)]
	public void ItShouldFlagNeedsReconnectWithTheCause(SocialAccountStatus from) {
		var account = SocialAccountSpec._Account(from);

		var changed = account.MarkNeedsReconnect("token refused");

		changed.Should().BeTrue();
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
		account.LastError.Should().Be("token refused");
	}

	[Fact]
	public void ItShouldKeepRevokedWhenFlaggingNeedsReconnect() {
		var account = SocialAccountSpec._Account(SocialAccountStatus.Revoked);

		var changed = account.MarkNeedsReconnect("token refused");

		changed.Should().BeFalse();
		account.Status.Should().Be(SocialAccountStatus.Revoked);
		account.LastError.Should().Be("old cause");
	}

	[Fact]
	public void ItShouldRevokeAndEraseSecretAndCause() {
		var account = SocialAccountSpec._Account(SocialAccountStatus.Active);

		account.Revoke();

		account.Status.Should().Be(SocialAccountStatus.Revoked);
		account.ProtectedCredentials.Should().BeEmpty();
		account.LastError.Should().BeNull();
	}

	[Fact]
	public void ItShouldRecordSuccessWithoutChangingStatus() {
		var account = SocialAccountSpec._Account(SocialAccountStatus.NeedsReconnect);

		account.RecordSuccess(SocialAccountSpec._Now);

		account.LastSuccessAt.Should().Be(SocialAccountSpec._Now);
		account.Status.Should().Be(SocialAccountStatus.NeedsReconnect);
	}

	[Fact]
	public void ItShouldExposeTheReconnectSpecificationAsPredicate() {
		var spec = SocialAccount.CanBeFlaggedForReconnect.Compile();

		spec(SocialAccountSpec._Account(SocialAccountStatus.Active)).Should().BeTrue();
		spec(SocialAccountSpec._Account(SocialAccountStatus.NeedsReconnect)).Should().BeTrue();
		spec(SocialAccountSpec._Account(SocialAccountStatus.Revoked)).Should().BeFalse();
	}
}
