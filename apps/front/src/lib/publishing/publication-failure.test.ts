import { describe, expect, test } from 'vitest';

import {
	accountProfileUrl,
	failureCauseMessageKey,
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
		['@jobspec.bsky.social', 'https://bsky.app/role/jobspec.bsky.social'],
		['me@social.example', 'https://social.example/@me'],
		['@me@social.example', 'https://social.example/@me'],
	])('derives the role of %s', (label, url) => {
		expect(accountProfileUrl(label)).toBe(url);
	});

	test.each([[null], [''], ['My brand'], ['@nodots']])(
		'omits the link for %s',
		(label) => {
			expect(accountProfileUrl(label)).toBeNull();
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
