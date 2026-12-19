/**
 * Stable codes the API stores for a cause it wrote itself (`failureReason` on a social
 * account), mapped to their copy. The sentences live in `social-accounts`, the namespace
 * every screen that shows a reason already loads. An unknown or missing code returns
 * undefined: the caller falls back to the provider's `lastError` text.
 */
type SocialAccountFailureReasonCopy = {
	sentenceKey: string;
	/** What to do about it once the page is imported; the drawer leaves it out. */
	fixKey: string;
};

const FAILURE_REASONS = new Map<string, SocialAccountFailureReasonCopy>([
	[
		'aggregator_needs_reconnection',
		{
			sentenceKey: 'social-accounts:reason-aggregator-needs-reconnection',
			fixKey: 'social-accounts:reason-aggregator-needs-reconnection-fix',
		},
	],
	[
		'aggregator_cannot_post',
		{
			sentenceKey: 'social-accounts:reason-aggregator-cannot-post',
			fixKey: 'social-accounts:reason-aggregator-cannot-post-fix',
		},
	],
]);

export const socialAccountFailureReason = (
	code: string | null | undefined,
): SocialAccountFailureReasonCopy | undefined =>
	code ? FAILURE_REASONS.get(code) : undefined;
