import { isVisuallyBlank } from '~/lib/is-visually-blank';

/**
 * Failure taxonomy for Failed / Paused publications (#647): every such row
 * carries exactly one category and therefore exactly one primary action.
 * The API stamps the category; rows from before categories existed arrive
 * with a null/unknown value and fall back per status.
 */
const PUBLICATION_FAILURE_CATEGORIES = [
	'reconnect',
	'fix_content',
	'retry_later',
	'unknown',
	'needs_review',
	'unsupported',
] as const;

type PublicationFailureCategory =
	(typeof PUBLICATION_FAILURE_CATEGORIES)[number];

export type PublicationFailureAction =
	| 'reconnect'
	| 'edit'
	| 'retry'
	| 'review'
	| 'none';

export type PublicationFailurePresentation = {
	tone: 'danger' | 'info' | 'neutral' | 'primary' | 'success' | 'warning';
	pillKey: string;
	/** Generic sentence shown when the stored cause is blank (#2013). */
	messageKey: string;
	primaryAction: PublicationFailureAction;
};

const FAILURE_PRESENTATION = {
	reconnect: {
		tone: 'warning',
		pillKey: 'posts:publication-category-reconnect',
		messageKey: 'posts:publication-category-message-reconnect',
		primaryAction: 'reconnect',
	},
	fix_content: {
		tone: 'danger',
		pillKey: 'posts:publication-category-fix-content',
		messageKey: 'posts:publication-category-message-fix-content',
		primaryAction: 'edit',
	},
	retry_later: {
		tone: 'warning',
		pillKey: 'posts:publication-category-retry-later',
		messageKey: 'posts:publication-category-message-retry-later',
		primaryAction: 'retry',
	},
	unknown: {
		tone: 'neutral',
		pillKey: 'posts:publication-category-unknown',
		messageKey: 'posts:publication-category-message-unknown',
		primaryAction: 'retry',
	},
	// #2176: an ambiguous write could not be ruled in or out. The user checks the
	// provider profile, then marks the post published (primary) or retries.
	needs_review: {
		tone: 'warning',
		pillKey: 'posts:publication-category-needs-review',
		messageKey: 'posts:publication-category-message-needs-review',
		primaryAction: 'review',
	},
	// #2739: the network has no integration on this account's route. Retrying cannot
	// help, so no action is offered; the account itself is fine.
	unsupported: {
		tone: 'neutral',
		pillKey: 'posts:publication-category-unsupported',
		messageKey: 'posts:publication-category-message-unsupported',
		primaryAction: 'none',
	},
} satisfies Record<PublicationFailureCategory, PublicationFailurePresentation>;

const isFailureCategory = (
	value: string,
): value is PublicationFailureCategory =>
	(PUBLICATION_FAILURE_CATEGORIES as readonly string[]).includes(value);

/** Presentation for a Failed/Paused row; null for every other status. */
const baseFailurePresentation = (
	status: string,
	category: string | null,
): PublicationFailurePresentation => {
	if (category !== null && isFailureCategory(category)) {
		return FAILURE_PRESENTATION[category];
	}
	if (status === 'paused') {
		return FAILURE_PRESENTATION.reconnect;
	}
	return FAILURE_PRESENTATION.unknown;
};

/** Translation key of the sentence shown when the API sends no provider cause
 * (the API sends the category, never an English default). An unknown or new
 * category reads as the generic message of its status. */
export const failureCauseMessageKey = (
	status: string,
	category: string | null,
): string => baseFailurePresentation(status, category).messageKey;

/** The sentence each stable reason code stands for (the API sends the code,
 * never the sentence). */
const FAILURE_REASON_MESSAGE_KEYS = new Map([
	['post_deleted', 'posts:publication-reason-post-deleted'],
	['account_disconnected', 'posts:publication-reason-account-disconnected'],
	['missed_while_paused', 'posts:publication-reason-missed-while-paused'],
	[
		'already_maybe_published',
		'posts:publication-reason-already-maybe-published',
	],
	['attempts_exhausted', 'posts:publication-reason-attempts-exhausted'],
	[
		'account_needs_reconnect',
		'posts:publication-reason-account-needs-reconnect',
	],
	['operator_disabled', 'posts:publication-reason-operator-disabled'],
	['post_unpublishable', 'posts:publication-reason-post-unpublishable'],
	['content_refused', 'posts:publication-reason-content-refused'],
	['media_missing', 'posts:publication-reason-media-missing'],
	['left_aggregator', 'posts:publication-reason-left-aggregator'],
	['cannot_confirm', 'posts:publication-reason-cannot-confirm'],
	['provider_not_supported', 'posts:publication-reason-provider-not-supported'],
	['organisation_unusable', 'posts:publication-reason-organisation-unusable'],
]);

/** The sentence of each key the API stores as the cause when an aggregator gives no message. */
const AGGREGATOR_FAILURE_CAUSE_KEYS = new Map([
	[
		'aggregator_failure.account_must_reconnect',
		'posts:aggregator-failure-account-must-reconnect',
	],
	[
		'aggregator_failure.content_refused',
		'posts:aggregator-failure-content-refused',
	],
	[
		'aggregator_failure.quota_exhausted',
		'posts:aggregator-failure-quota-exhausted',
	],
	['aggregator_failure.rate_limit', 'posts:aggregator-failure-rate-limit'],
	['aggregator_failure.spam', 'posts:aggregator-failure-spam'],
	[
		'aggregator_failure.platform_error',
		'posts:aggregator-failure-platform-error',
	],
	['aggregator_failure.system_error', 'posts:aggregator-failure-system-error'],
	['aggregator_failure.no_reason', 'posts:aggregator-failure-no-reason'],
]);

/** The numbers a failure sentence needs (the API sends them as fields, never
 * inside a sentence): the failing thread segment and the thread length, and the
 * missing image, all 1-based. */
export type FailureDetail = {
	segment: number | null;
	segmentTotal: number | null;
	image: number | null;
};

/** The detail of an API row (history or queue item); undefined when it has none. */
export const failureDetailOf = (item: {
	failureSegment?: number | null;
	failureSegmentTotal?: number | null;
	failureImage?: number | null;
}): FailureDetail | undefined => {
	const detail = {
		segment: item.failureSegment ?? null,
		segmentTotal: item.failureSegmentTotal ?? null,
		image: item.failureImage ?? null,
	};
	if (Object.values(detail).every((value) => value === null)) {
		return undefined;
	}
	return detail;
};

export type FailureCauseText = {
	/** Translation key of the sentence to show, null when the provider text is shown alone. */
	messageKey: string | null;
	/** Provider-written cause, null when it gave none. */
	cause: string | null;
	/** Translation key of our own reason when the aggregator gave no message; `cause` then holds the stored key. */
	causeKey?: string;
	/** Values the sentence interpolates (the missing image), when it has any. */
	messageParams?: { image: number; segment?: number };
	/** Where a thread stopped, when the failure came part-way through one. */
	progress?: { published: number; total: number; segment: number };
};

const messageKeyOf = (
	reasonKey: string,
	detail: FailureDetail | undefined,
): Pick<FailureCauseText, 'messageKey' | 'messageParams'> => {
	if (
		reasonKey !== 'posts:publication-reason-media-missing' ||
		detail?.image == null
	) {
		return { messageKey: reasonKey };
	}
	if (detail.segment === null) {
		return { messageKey: reasonKey, messageParams: { image: detail.image } };
	}
	return {
		messageKey: 'posts:publication-reason-media-missing-in-segment',
		messageParams: { image: detail.image, segment: detail.segment },
	};
};

const progressOf = (
	reason: string | null,
	detail: FailureDetail | undefined,
): FailureCauseText['progress'] => {
	// A missing image names its own segment; every other thread failure says how far it got.
	if (
		reason === 'media_missing' ||
		detail?.segment == null ||
		detail.segmentTotal === null
	) {
		return undefined;
	}
	return {
		published: detail.segment - 1,
		total: detail.segmentTotal,
		segment: detail.segment,
	};
};

/** What to show for a Failed/Paused row's cause: the sentence of its reason
 * code, else (no provider text) the category's message, else the provider text;
 * plus where a thread stopped. One rule for history, queue and calendar. */
export const failureCauseText = ({
	status,
	category,
	reason,
	cause,
	detail,
}: {
	status: string;
	category: string | null;
	reason: string | null;
	cause: string | null;
	detail?: FailureDetail;
}): FailureCauseText => {
	// A key this front does not know (a newer API) is no cause: the reason sentence is enough.
	const trimmed =
		cause === null || isVisuallyBlank(cause) ? null : cause.trim();
	const providerCause =
		trimmed?.startsWith('aggregator_failure.') === true &&
		!AGGREGATOR_FAILURE_CAUSE_KEYS.has(trimmed)
			? null
			: trimmed;
	const progress = progressOf(reason, detail);
	const reasonKey =
		reason === null ? undefined : FAILURE_REASON_MESSAGE_KEYS.get(reason);
	const shown: FailureCauseText =
		reasonKey === undefined
			? {
					messageKey:
						providerCause === null
							? failureCauseMessageKey(status, category)
							: null,
					cause: providerCause,
				}
			: { ...messageKeyOf(reasonKey, detail), cause: providerCause };
	const causeKey =
		providerCause === null
			? undefined
			: AGGREGATOR_FAILURE_CAUSE_KEYS.get(providerCause);
	const withKey = causeKey === undefined ? shown : { ...shown, causeKey };
	return progress === undefined ? withKey : { ...withKey, progress };
};

/** An account that is not Active cannot publish, so a "Retry now" primary
 * action would only pause the row again: offer the reconnect action instead. */
export const publicationFailurePresentation = (
	status: string | null,
	category: string | null,
	accountUsable: boolean,
): PublicationFailurePresentation | null => {
	if (status !== 'failed' && status !== 'paused') {
		return null;
	}
	const base = baseFailurePresentation(status, category);
	if (base.primaryAction === 'retry' && !accountUsable) {
		return { ...base, primaryAction: 'reconnect' };
	}
	return base;
};

export type RetryAvailability =
	| { enabled: true }
	| { enabled: false; reasonKey: string };

/** Mirrors the API rules: only Failed/Paused rows retry, the account must be
 * Active, only the newest publication of a post+account pair retries, and the
 * caller needs publish rights. */
export const retryAvailability = ({
	status,
	accountUsable,
	superseded,
	canPublish,
}: {
	status: string | null;
	accountUsable: boolean;
	superseded: boolean;
	canPublish: boolean;
}): RetryAvailability => {
	if (status !== 'failed' && status !== 'paused') {
		return {
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-status',
		};
	}
	if (!canPublish) {
		return {
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-permission',
		};
	}
	if (!accountUsable) {
		return {
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-reconnect',
		};
	}
	if (superseded) {
		return {
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-superseded',
		};
	}
	return { enabled: true };
};

/** The account's profile page on its network, derived from the display label
 * (`@name.bsky.social` for Bluesky, `name@host` for Mastodon and Pixelfed) and
 * read according to the account's network, never from how the label looks;
 * null for other networks or when the label does not clearly name one, so the
 * link is simply omitted. */
export const accountProfileUrl = (
	label: string | null,
	provider: string | null,
): string | null => {
	const handle = (label ?? '').trim().replace(/^@/, '');
	if (provider === 'mastodon' || provider === 'pixelfed') {
		const fediverse = /^([\w.-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(handle);
		return fediverse ? `https://${fediverse[2]}/@${fediverse[1]}` : null;
	}
	if (provider === 'bluesky' && /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(handle)) {
		return `https://bsky.app/profile/${handle}`;
	}
	return null;
};
