/**
 * Stable codes the API stores for a cause it wrote itself (`failureReason` on a social
 * account), mapped to the i18n key holding the sentence. An unknown or missing code
 * returns null: the caller falls back to the provider's `lastError` text.
 */
const FAILURE_REASON_KEYS = {
	aggregator_needs_reconnection:
		'posts:social-account-reason-aggregator-needs-reconnection',
	aggregator_cannot_post: 'posts:social-account-reason-aggregator-cannot-post',
} as const;

export type SocialAccountFailureReasonKey =
	(typeof FAILURE_REASON_KEYS)[keyof typeof FAILURE_REASON_KEYS];

export const socialAccountFailureReasonKey = (
	code: string | null | undefined,
): SocialAccountFailureReasonKey | null => {
	if (code === 'aggregator_needs_reconnection') {
		return FAILURE_REASON_KEYS.aggregator_needs_reconnection;
	}
	if (code === 'aggregator_cannot_post') {
		return FAILURE_REASON_KEYS.aggregator_cannot_post;
	}
	return null;
};
