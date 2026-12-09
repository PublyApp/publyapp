using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Entities;

// Unit specs for the rule "which address was this invitation sent to": the entity owns it,
// so it is checked without a database.
public sealed class InvitationSpec {
	private static Invitation _Build(string email) {
		return new Invitation {
			Email = email,
			Token = "token",
			ExpiresAt = DateTime.UtcNow.AddDays(1),
			InvitedByUserId = Guid.NewGuid(),
		};
	}

	[Fact]
	public void ItShouldBeAddressedToTheSameAddress() {
		var invitation = InvitationSpec._Build("invitee@example.com");

		invitation.IsAddressedTo("invitee@example.com").Should().BeTrue();
	}

	[Fact]
	public void ItShouldBeAddressedToTheSameAddressInAnotherCase() {
		var invitation = InvitationSpec._Build("invitee@example.com");

		invitation.IsAddressedTo("Invitee@Example.COM").Should().BeTrue();
	}

	[Fact]
	public void ItShouldNotBeAddressedToAnotherAddress() {
		var invitation = InvitationSpec._Build("invitee@example.com");

		invitation.IsAddressedTo("someone.else@example.com").Should().BeFalse();
	}
}
