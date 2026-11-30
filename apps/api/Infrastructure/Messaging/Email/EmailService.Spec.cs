using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fakes;

using Xunit;

namespace PublyApp.Api.Infrastructure.Messaging.Email;

// Proves the service is the one send path the email jobs use: a prepared envelope and
// its job-stable idempotency key reach the port unchanged.
public sealed class EmailServiceSpec {
	[Fact]
	public async Task ItShouldForwardThePreparedEnvelopeAndIdempotencyKeyToThePort() {
		var sender = new MemoryEmailAdapter();
		var service = new EmailService(sender);
		var request = EmailTemplates.StaffInvitation("invitee@example.com", "token-123");

		var receipt = await service.SendAsync(request, "job-key", CancellationToken.None);

		var send = sender.Sends.Should().ContainSingle().Subject;
		send.Request.Should().BeSameAs(request);
		send.IdempotencyKey.Should().Be("job-key");
		receipt.ProviderMessageId.Should().Be(send.MessageId);
	}
}
