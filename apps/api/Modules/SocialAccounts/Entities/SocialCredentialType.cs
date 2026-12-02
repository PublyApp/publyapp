namespace PublyApp.Api.Modules.SocialAccounts.Entities;

public enum SocialCredentialType {
	AppPassword = 0,
	OAuth = 1,
	WebhookUrl = 2,
	// Credentials live with the aggregator: the account keeps no secret of its own.
	Aggregated = 3,
}
