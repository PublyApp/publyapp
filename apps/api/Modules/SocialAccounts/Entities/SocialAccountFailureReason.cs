namespace PublyApp.Api.Modules.SocialAccounts.Entities;

/// <summary>
/// A stable code for why an account needs reconnection, for causes WE write (the API sends
/// the code; the front owns the EN and FR sentence, like <c>PublicationFailureReason</c>).
/// Null when the cause is provider-written text in <c>LastError</c>. Stored as a number
/// (CK_SocialAccount_FailureReason).
/// </summary>
public enum SocialAccountFailureReason {
	/// <summary>The aggregator reports the account's link to the platform as dead.</summary>
	AggregatorNeedsReconnection = 1,
	/// <summary>The aggregator will not post to the account (not enabled for posting).</summary>
	AggregatorCannotPost = 2,
}
