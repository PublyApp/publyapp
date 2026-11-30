using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fakes;

using Xunit;

namespace PublyApp.Api.Infrastructure.Messaging.Email;

// The render helpers are the exact same templates the shipped methods used.
public sealed class AuthEmailServiceSpec {
	[Fact]
	public void ItShouldRenderTheWelcomeAndRequestVariantsThroughTheSameTemplates() {
		var service = new AuthEmailService(new EmailService(new MemoryEmailAdapter()));

		service.RenderEmailVerification("user@example.com", "token", isWelcome: true)
			.Subject.Should().Be(
				EmailTemplates.EmailVerificationWelcome("user@example.com", "token").Subject
			);
		service.RenderEmailVerification("user@example.com", "token", isWelcome: false)
			.Subject.Should().Be(
				EmailTemplates.EmailVerificationRequest("user@example.com", "token").Subject
			);
	}
}
