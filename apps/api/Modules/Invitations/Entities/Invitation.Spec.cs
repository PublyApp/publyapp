using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Entities;

public sealed class InvitationSpec {
	private static readonly DateTime _Now = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);
	private const int _TokenLength = 32;

	[Fact]
	public void ItShouldIssueAStaffInvitationInAValidInitialState() {
		var roleId = Guid.NewGuid();
		var invitedBy = Guid.NewGuid();

		var invitation = Invitation.IssueForStaff(
			"Person@Example.COM", [roleId], invitedBy, InvitationSpec._Now, InvitationSpec._TokenLength
		);

		invitation.Email.Should().Be("person@example.com");
		invitation.IsStaffInvitation.Should().BeTrue();
		invitation.Status.Should().Be(InvitationStatus.Pending);
		invitation.InvitedByUserId.Should().Be(invitedBy);
		invitation.RoleIds.Should().Equal(roleId);
		invitation.Token.Should().HaveLength(InvitationSpec._TokenLength);
		invitation.ExpiresAt.Should().Be(InvitationSpec._Now + Invitation.Lifetime);
	}

	[Fact]
	public void ItShouldIssueATenantInvitationInAValidInitialState() {
		var tenantId = Guid.NewGuid();

		var invitation = Invitation.IssueForTenant(
			"Owner@Example.COM", tenantId, [], Guid.NewGuid(), InvitationSpec._Now, InvitationSpec._TokenLength
		);

		invitation.Email.Should().Be("owner@example.com");
		invitation.IsTenantInvitation.Should().BeTrue();
		invitation.TenantId.Should().Be(tenantId);
		invitation.Status.Should().Be(InvitationStatus.Pending);
		invitation.RoleIds.Should().BeEmpty();
		invitation.ExpiresAt.Should().Be(InvitationSpec._Now.AddDays(7));
	}

	[Fact]
	public void ItShouldCleanTheAddressOfEveryKindOfInvitation() {
		const string raw = "  Person@Example.COM ";
		var id = Guid.NewGuid();

		var staff = Invitation.IssueForStaff(raw, [], id, InvitationSpec._Now, InvitationSpec._TokenLength);
		var tenant = Invitation.IssueForTenant(raw, id, [], id, InvitationSpec._Now, InvitationSpec._TokenLength);
		var project = Invitation.CreateProjectInvitationWithRoles(raw, id, id, [], id, InvitationSpec._Now, "token");

		new[] { staff.Email, tenant.Email, project.Email }.Should().AllBe("person@example.com");
	}

	[Theory]
	[InlineData(0, null)]
	[InlineData(2, null)]
	[InlineData(3, "Cannot assign more than 2 roles")]
	public void ItShouldTellWhyAnInvitationGivesTooManyRoles(int roleCount, string? expected) {
		var roleIds = Enumerable.Range(0, roleCount).Select(_ => Guid.NewGuid()).ToList();

		Invitation.GetTooManyRolesReason(roleIds, maxRoles: 2).Should().Be(expected);
	}

	[Fact]
	public void ItShouldCountAndGiveARepeatedRoleOnce() {
		var first = Guid.NewGuid();
		var second = Guid.NewGuid();
		List<Guid> roleIds = [first, second, first];

		Invitation.GetTooManyRolesReason(roleIds, maxRoles: 2).Should().BeNull();
		Invitation.IssueForStaff("a@example.com", roleIds, first, InvitationSpec._Now, InvitationSpec._TokenLength)
			.RoleIds.Should().Equal(first, second);
		Invitation.IssueForTenant("a@example.com", first, roleIds, first, InvitationSpec._Now, InvitationSpec._TokenLength)
			.RoleIds.Should().Equal(first, second);
	}

	[Fact]
	public void ItShouldDrawADifferentTokenForEveryInvitation() {
		var first = Invitation.IssueForStaff("a@example.com", [], Guid.NewGuid(), InvitationSpec._Now, InvitationSpec._TokenLength);
		var second = Invitation.IssueForStaff("a@example.com", [], Guid.NewGuid(), InvitationSpec._Now, InvitationSpec._TokenLength);

		first.Token.Should().NotBe(second.Token);
	}

	public static TheoryData<InvitationStatus, bool, int, bool> CanBeAcceptedCases { get; } = new() {
		{ InvitationStatus.Pending, false, 1, true },
		{ InvitationStatus.Pending, false, 0, false },
		{ InvitationStatus.Pending, false, -1, false },
		{ InvitationStatus.Pending, true, 1, false },
		{ InvitationStatus.Accepted, false, 1, false },
		{ InvitationStatus.Revoked, false, 1, false },
	};

	[Theory]
	[MemberData(nameof(InvitationSpec.CanBeAcceptedCases))]
	public void ItShouldOnlyBeAcceptableWhenPendingNotDeletedAndNotExpired(
		InvitationStatus status, bool isDeleted, int secondsBeforeExpiry, bool expected
	) {
		var invitation = InvitationSpec._Build(status, InvitationSpec._Now.AddSeconds(secondsBeforeExpiry));
		invitation.IsDeleted = isDeleted;

		invitation.CanBeAccepted(InvitationSpec._Now).Should().Be(expected);
	}

	[Theory]
	[InlineData(InvitationStatus.Pending, 1, true)]
	[InlineData(InvitationStatus.Pending, 0, false)]
	[InlineData(InvitationStatus.Pending, -1, false)]
	[InlineData(InvitationStatus.Accepted, 1, false)]
	[InlineData(InvitationStatus.Revoked, 1, false)]
	public void ItShouldCompileTheOpenSpecificationToPendingAndNotExpired(
		InvitationStatus status, int secondsBeforeExpiry, bool expected
	) {
		var isOpen = Invitation.IsOpen(InvitationSpec._Now).Compile();
		var invitation = InvitationSpec._Build(status, InvitationSpec._Now.AddSeconds(secondsBeforeExpiry));

		isOpen(invitation).Should().Be(expected);
	}

	[Fact]
	public void ItShouldRevokeAPendingInvitationAndStampTheTime() {
		var invitation = InvitationSpec._Build(InvitationStatus.Pending, InvitationSpec._Now.AddDays(1));

		invitation.Revoke(InvitationSpec._Now);

		invitation.IsRevoked().Should().BeTrue();
		invitation.RevokedAt.Should().Be(InvitationSpec._Now);
		invitation.CanBeAccepted(InvitationSpec._Now).Should().BeFalse();
	}

	[Fact]
	public void ItShouldAcceptAPendingInvitationAndStampTheTime() {
		var invitation = InvitationSpec._Build(InvitationStatus.Pending, InvitationSpec._Now.AddDays(1));

		invitation.Accept(InvitationSpec._Now);

		invitation.IsAccepted().Should().BeTrue();
		invitation.AcceptedAt.Should().Be(InvitationSpec._Now);
		invitation.CanBeAccepted(InvitationSpec._Now).Should().BeFalse();
	}

	[Fact]
	public void ItShouldBeAddressedToTheSameAddress() {
		var invitation = InvitationSpec._BuildFor("invitee@example.com");

		invitation.IsAddressedTo("invitee@example.com").Should().BeTrue();
	}

	[Fact]
	public void ItShouldBeAddressedToTheSameAddressInAnotherCase() {
		var invitation = InvitationSpec._BuildFor("invitee@example.com");

		invitation.IsAddressedTo("Invitee@Example.COM").Should().BeTrue();
	}

	[Fact]
	public void ItShouldNotBeAddressedToAnotherAddress() {
		var invitation = InvitationSpec._BuildFor("invitee@example.com");

		invitation.IsAddressedTo("someone.else@example.com").Should().BeFalse();
	}

	[Theory]
	[InlineData(InvitationStatus.Pending, 1, null)]
	[InlineData(InvitationStatus.Pending, 0, InvitationNotPendingReason.Expired)]
	[InlineData(InvitationStatus.Pending, -1, InvitationNotPendingReason.Expired)]
	[InlineData(InvitationStatus.Accepted, 1, InvitationNotPendingReason.Accepted)]
	[InlineData(InvitationStatus.Accepted, -1, InvitationNotPendingReason.Accepted)]
	[InlineData(InvitationStatus.Revoked, 1, InvitationNotPendingReason.Revoked)]
	[InlineData(InvitationStatus.Revoked, -1, InvitationNotPendingReason.Revoked)]
	public void ItShouldTellWhyAnInvitationCanNoLongerBeRevokedOrResent(
		InvitationStatus status,
		int expiresInDays,
		InvitationNotPendingReason? expected
	) {
		// The expiry instant itself counts as expired (ExpiresAt <= now).
		var invitation = InvitationSpec._Build(status, InvitationSpec._Now.AddDays(expiresInDays));

		invitation.GetNotPendingReason(InvitationSpec._Now).Should().Be(expected);
	}

	private static Invitation _BuildFor(string email) {
		return new Invitation {
			Email = email,
			Token = "token",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
			InvitedByUserId = Guid.NewGuid(),
		};
	}

	private static Invitation _Build(InvitationStatus status, DateTime expiresAt) {
		return new Invitation {
			Email = "person@example.com",
			Token = "token",
			ExpiresAt = expiresAt,
			InvitedByUserId = Guid.NewGuid(),
			Status = status,
		};
	}
}
