namespace PublyApp.Api.Modules.Publishing.Providers;

/// <summary>
/// The ONE same-key / new-key / age-window rule shared by every provider whose dedupe
/// protection is an idempotency key with a known lifetime (#2176, #2343). A resend is
/// safe only under the SAME key and inside the window; anything else is the user's call.
/// </summary>
public static class IdempotentResendRule {
	public static ReconcileResult Evaluate(
		bool sameKey,
		DateTime firstAttemptAtUtc,
		TimeSpan window,
		string newKeyCause,
		string staleCause
	) {
		if (!sameKey) {
			return new ReconcileResult.NeedsReview(newKeyCause);
		}

		return DateTime.UtcNow - firstAttemptAtUtc <= window
			? new ReconcileResult.SafeToResend()
			: new ReconcileResult.NeedsReview(staleCause);
	}
}
