using PublyApp.Api.Lib;
using PublyApp.Api.Modules.Auth.Utils;
namespace PublyApp.Api.Infrastructure.Messaging.Email;

/// <summary>
/// Renders the transactional-email <see cref="EmailRequest"/> for each kind, in ONE
/// place. Shared by <see cref="EmailService"/> (inline sends) and the email job
/// handlers (which freeze the rendered request into <c>email_prepared_sends</c> and
/// resend the stored bytes byte-identically — design §4.5, F7). Extracting the
/// rendering here keeps the on-the-wire output identical to the shipped
/// <see cref="EmailService"/> methods, so the old dispatcher's output never drifts.
/// </summary>
public static class EmailTemplates {
	private static string _CreateHtmlLink(string url, string text) {
		string linkStyle = "text-decoration: underline; color: #007bff;";
		return $"<a href=\"{url}\" style=\"{linkStyle}\">{text}</a>";
	}

	private static string _SenderFrom(AppEnvironment env) {
		return $"{env.DEFAULT_EMAIL_SENDER_NAME} <{env.DEFAULT_EMAIL_SENDER_EMAIL}>";
	}

	public static EmailRequest TenantInvitation(
		string email,
		string tenantName,
		string token
	) {
		var env = AppEnvironment.Instance;
		var invitationUrl = AuthUtils.CreateAcceptInvitationUrl(token, email);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"You have been invited to join {tenantName} on {env.APP_NAME}",
			HtmlBody = $"""
				You have been invited to join {tenantName} on {env.APP_NAME}.
				<br />
				Please accept the invitation by clicking the link below:
				<br />
				{EmailTemplates._CreateHtmlLink(invitationUrl, "Accept the invitation")}
				"""
		};
	}

	public static EmailRequest StaffInvitation(string email, string token) {
		var env = AppEnvironment.Instance;
		var invitationUrl = AuthUtils.CreateAcceptInvitationUrl(token, email);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"You have been invited to join the staff of {env.APP_NAME}",
			HtmlBody = $"""
				You have been invited to join {env.APP_NAME} as a staff member.
				<br />
				Please accept the invitation to join the staff by clicking the link below:
				<br />
				{EmailTemplates._CreateHtmlLink(invitationUrl, "Accept the invitation")}
				"""
		};
	}

	/// <summary>
	/// Security notice after a signed-in user changed their own password. No user
	/// locale is stored, so the text is English then French in one message.
	/// </summary>
	public static EmailRequest PasswordChanged(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = EmailTemplates._CreateHtmlLink(
			AuthUtils.GetFrontendLoginPageUrl(),
			env.APP_NAME
		);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = "Your password was changed / Votre mot de passe a été modifié",
			HtmlBody = $"""
				Your {env.APP_NAME} password was just changed and your other sessions were signed out.
				<br />
				If this was not you, reset your password right away from {loginLink} ("Forgot password").
				<br /><br />
				Le mot de passe de votre compte {env.APP_NAME} vient d'être modifié et vos autres sessions ont été déconnectées.
				<br />
				Si ce n'était pas vous, réinitialisez votre mot de passe tout de suite depuis {loginLink} (« Mot de passe oublié »).
				"""
		};
	}

	public static EmailRequest PasswordResetNotification(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = EmailTemplates._CreateHtmlLink(AuthUtils.GetFrontendLoginPageUrl(), "logging in");

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"Your password has been reset",
			HtmlBody = $"""
				Your password has been successfully reset.
				<br />
				You can continue to use {env.APP_NAME} by {loginLink}
				"""
		};
	}

	public static EmailRequest EmailVerifiedNotification(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = EmailTemplates._CreateHtmlLink(AuthUtils.GetFrontendLoginPageUrl(), "logging in");

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"Your email has been verified",
			HtmlBody = $"""
				Your email has been successfully verified.
				<br />
				You can continue to use {env.APP_NAME} by {loginLink}
				"""
		};
	}

	public static EmailRequest PasswordReset(string email, string token) {
		var env = AppEnvironment.Instance;
		var resetPasswordUrl = AuthUtils.CreateResetPasswordUrl(token, email);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"Your password reset request",
			HtmlBody = $"""
				You have requested to reset your password.
				<br />
				Please reset your password by clicking the link below:
				<br />
				{EmailTemplates._CreateHtmlLink(resetPasswordUrl, "Reset your password")}
				"""
		};
	}

	public static EmailRequest EmailVerificationWelcome(string email, string token) {
		var env = AppEnvironment.Instance;
		var verificationUrl = AuthUtils.CreateVerificationUrl(token, email);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"Welcome to {env.APP_NAME}",
			HtmlBody = $"""
				Welcome to {env.APP_NAME}.
				<br />
				Please verify your email by clicking the link below:
				<br />
				{EmailTemplates._CreateHtmlLink(verificationUrl, "Verify your email")}
				"""
		};
	}

	public static EmailRequest EmailVerificationRequest(string email, string token) {
		var env = AppEnvironment.Instance;
		var verificationUrl = AuthUtils.CreateVerificationUrl(token, email);

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"Your email verification request",
			HtmlBody = $"""
				You have requested to verify your email address.
				<br />
				Please verify your email by clicking the link below:
				<br />
				{EmailTemplates._CreateHtmlLink(verificationUrl, "Verify your email")}
				"""
		};
	}

	// #291: rendered for `email.staff-joined-notification.v1`. Byte-identical to the
	// shipped `StaffEmailService.SendJoinedStaffNotificationEmailAsync` body so the legacy
	// in-process send and the job-queue send produce the same on-the-wire message —
	// no drift between the two paths while both were live, and no drift between the
	// historical send and the durable job it replaces.
	public static EmailRequest StaffJoinedNotification(string email) {
		var env = AppEnvironment.Instance;
		var loginLink = EmailTemplates._CreateHtmlLink(AuthUtils.GetFrontendLoginPageUrl(), "logging in");

		return new EmailRequest {
			To = email,
			From = EmailTemplates._SenderFrom(env),
			Subject = $"You have been added as a staff member",
			HtmlBody = $"""
				You have been added as a staff member to {env.APP_NAME}.
				<br />
				You can continue to use {env.APP_NAME} by {loginLink}
				"""
		};
	}
}
