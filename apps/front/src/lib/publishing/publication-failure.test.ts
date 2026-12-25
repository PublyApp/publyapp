import { describe, expect, test } from 'vitest';

import {
	accountProfileUrl,
	failureCauseMessageKey,
	failureCauseText,
	failureDetailOf,
	publicationFailurePresentation,
	retryAvailability,
} from './publication-failure';

describe('publicationFailurePresentation', () => {
	test.each([
		['reconnect', 'reconnect'],
		['fix_content', 'edit'],
		['retry_later', 'retry'],
		['unknown', 'retry'],
		['needs_review', 'review'],
		['unsupported', 'none'],
	])('%s maps to one primary action (%s)', (category, action) => {
		expect(
			publicationFailurePresentation('failed', category, true)?.primaryAction,
		).toBe(action);
	});

	test('is null for statuses that did not fail', () => {
		for (const status of ['scheduled', 'in_progress', 'published', null]) {
			expect(
				publicationFailurePresentation(status, 'unknown', true),
			).toBeNull();
		}
	});

	test('falls back per status when the category is absent or drifted', () => {
		expect(
			publicationFailurePresentation('failed', null, true)?.primaryAction,
		).toBe('retry');
		expect(
			publicationFailurePresentation('paused', 'weird', true)?.primaryAction,
		).toBe('reconnect');
	});
});

describe('retryAvailability', () => {
	const base = {
		status: 'failed',
		accountUsable: true,
		superseded: false,
		canPublish: true,
	};

	test('enabled for failed and paused rows', () => {
		expect(retryAvailability(base).enabled).toBe(true);
		expect(retryAvailability({ ...base, status: 'paused' }).enabled).toBe(true);
	});

	test('disabled with a reason for every other status', () => {
		for (const status of ['scheduled', 'in_progress', 'published', null]) {
			expect(retryAvailability({ ...base, status })).toEqual({
				enabled: false,
				reasonKey: 'posts:publication-retry-disabled-status',
			});
		}
	});

	test('any row of an unusable account waits for a reconnect', () => {
		for (const status of ['paused', 'failed']) {
			expect(
				retryAvailability({ ...base, status, accountUsable: false }),
			).toEqual({
				enabled: false,
				reasonKey: 'posts:publication-retry-disabled-reconnect',
			});
		}
	});

	test('a superseded row cannot be retried', () => {
		expect(retryAvailability({ ...base, superseded: true })).toEqual({
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-superseded',
		});
	});

	test('retry-style categories switch to the reconnect action on an unusable account', () => {
		expect(
			publicationFailurePresentation('failed', 'retry_later', false)
				?.primaryAction,
		).toBe('reconnect');
		expect(
			publicationFailurePresentation('failed', 'fix_content', false)
				?.primaryAction,
		).toBe('edit');
	});

	test('requires publish permissions', () => {
		expect(retryAvailability({ ...base, canPublish: false })).toEqual({
			enabled: false,
			reasonKey: 'posts:publication-retry-disabled-permission',
		});
	});
});

describe('accountProfileUrl', () => {
	test.each([
		[
			'@jobspec.bsky.social',
			'bluesky',
			'https://bsky.app/profile/jobspec.bsky.social',
		],
		['me@social.example', 'mastodon', 'https://social.example/@me'],
		['@me@social.example', 'pixelfed', 'https://social.example/@me'],
	])('derives the profile of %s on %s', (label, provider, url) => {
		expect(accountProfileUrl(label, provider)).toBe(url);
	});

	test.each([
		['boutique.mg', 'facebook'],
		['boutique.mg', 'instagram'],
		['boutique.mg', 'discord_webhook'],
		['boutique.mg', null],
		['me@social.example', 'bluesky'],
		['@jobspec.bsky.social', 'mastodon'],
	])('omits the link for %s on %s', (label, provider) => {
		expect(accountProfileUrl(label, provider)).toBeNull();
	});

	test.each([[null], [''], ['My brand'], ['@nodots']])(
		'omits the link for the label %s',
		(label) => {
			expect(accountProfileUrl(label, 'bluesky')).toBeNull();
			expect(accountProfileUrl(label, 'mastodon')).toBeNull();
		},
	);
});

describe('failureCauseMessageKey', () => {
	test.each([
		['reconnect', 'posts:publication-category-message-reconnect'],
		['fix_content', 'posts:publication-category-message-fix-content'],
		['retry_later', 'posts:publication-category-message-retry-later'],
		['unknown', 'posts:publication-category-message-unknown'],
		['needs_review', 'posts:publication-category-message-needs-review'],
		['unsupported', 'posts:publication-category-message-unsupported'],
	])('%s has its own translated message', (category, key) => {
		expect(failureCauseMessageKey('failed', category)).toBe(key);
	});

	test('a new or missing category falls back to the generic message of its status', () => {
		expect(failureCauseMessageKey('failed', 'brand_new')).toBe(
			'posts:publication-category-message-unknown',
		);
		expect(failureCauseMessageKey('paused', null)).toBe(
			'posts:publication-category-message-reconnect',
		);
	});
});

describe('failureCauseText', () => {
	const base = { status: 'failed', category: 'retry_later' };

	test('a known reason code gives its sentence and keeps the provider text', () => {
		expect(
			failureCauseText({
				...base,
				reason: 'attempts_exhausted',
				cause: ' 503 ',
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-attempts-exhausted',
			cause: '503',
		});
	});

	test('an aggregator reason key is translated, other provider text is shown as is', () => {
		expect(
			failureCauseText({
				...base,
				reason: 'already_maybe_published',
				cause: 'aggregator_failure.spam',
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-already-maybe-published',
			cause: 'aggregator_failure.spam',
			causeKey: 'posts:aggregator-failure-spam',
		});
		expect(
			failureCauseText({
				...base,
				reason: 'already_maybe_published',
				cause: 'aggregator_failure.unheard_of',
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-already-maybe-published',
			cause: 'aggregator_failure.unheard_of',
		});
	});

	test.each([
		['operator_disabled', 'posts:publication-reason-operator-disabled'],
		['post_unpublishable', 'posts:publication-reason-post-unpublishable'],
		['content_refused', 'posts:publication-reason-content-refused'],
		['left_aggregator', 'posts:publication-reason-left-aggregator'],
		['cannot_confirm', 'posts:publication-reason-cannot-confirm'],
		[
			'provider_not_supported',
			'posts:publication-reason-provider-not-supported',
		],
		['organisation_unusable', 'posts:publication-reason-organisation-unusable'],
	])('the job handler reason %s has its own sentence', (reason, messageKey) => {
		expect(failureCauseText({ ...base, reason, cause: 'text' })).toEqual({
			messageKey,
			cause: 'text',
		});
	});

	test('a missing image names the image, and its segment when it is not the root', () => {
		const detail = { segment: null, segmentTotal: null, image: 2 };
		expect(
			failureCauseText({
				...base,
				reason: 'media_missing',
				cause: null,
				detail,
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-media-missing',
			messageParams: { image: 2 },
			cause: null,
		});
		expect(
			failureCauseText({
				...base,
				reason: 'media_missing',
				cause: null,
				detail: { ...detail, segment: 3, segmentTotal: 4 },
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-media-missing-in-segment',
			messageParams: { image: 2, segment: 3 },
			cause: null,
		});
	});

	test('a thread failure reports its progress next to any reason, and next to provider text alone', () => {
		const detail = { segment: 3, segmentTotal: 5, image: null };
		const progress = { published: 2, total: 5, segment: 3 };
		expect(
			failureCauseText({ ...base, reason: null, cause: '503', detail }),
		).toEqual({ messageKey: null, cause: '503', progress });
		expect(
			failureCauseText({
				...base,
				reason: 'attempts_exhausted',
				cause: null,
				detail,
			}),
		).toEqual({
			messageKey: 'posts:publication-reason-attempts-exhausted',
			cause: null,
			progress,
		});
	});

	test('failureDetailOf keeps the numbers an API row carries and drops an empty detail', () => {
		expect(failureDetailOf({})).toBeUndefined();
		expect(
			failureDetailOf({ failureSegment: 2, failureSegmentTotal: 3 }),
		).toEqual({ segment: 2, segmentTotal: 3, image: null });
	});

	test('no provider text and no reason gives the category message', () => {
		expect(
			failureCauseText({ ...base, reason: null, cause: '\u200B' }),
		).toEqual({
			messageKey: 'posts:publication-category-message-retry-later',
			cause: null,
		});
	});

	test('provider text alone shows as received; a new reason code is ignored', () => {
		const expected = { messageKey: null, cause: 'Bluesky said no' };
		expect(
			failureCauseText({ ...base, reason: null, cause: 'Bluesky said no' }),
		).toEqual(expected);
		expect(
			failureCauseText({
				...base,
				reason: 'brand_new',
				cause: 'Bluesky said no',
			}),
		).toEqual(expected);
	});
});
