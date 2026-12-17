/**
 * Stable codes the API stores for a cause it wrote itself (`failureReason` on a social
 * account), mapped to their copy. The sentences live in `social-accounts`, the namespace
 * every screen that shows a reason already loads. An unknown or missing code returns
 * undefined: the caller falls back to the provider's `lastError` text.
 */
type SocialAccountFailureReasonCopy = {
	sentenceKey: string;
	/** Replaces the « needs reconnection » banner title when the cause is not a reconnection. */
	titleKey: string | null;
	/** False when the native reconnect drawer cannot fix this cause. */
	canReconnect: boolean;
};

const FAILURE_REASONS = new Map<string, SocialAccountFailureReasonCopy>([
	[
		'aggregator_needs_reconnection',
		{
			sentenceKey: 'social-accounts:reason-aggregator-needs-reconnection',
			titleKey: null,
			canReconnect: true,
		},
	],
	[
		'aggregator_cannot_post',
		{
			sentenceKey: 'social-accounts:reason-aggregator-cannot-post',
			titleKey: 'social-accounts:reconnect-banner-title-cannot-post',
			canReconnect: false,
		},
	],
]);

export const socialAccountFailureReason = (
	code: string | null | undefined,
): SocialAccountFailureReasonCopy | undefined =>
	code ? FAILURE_REASONS.get(code) : undefined;
