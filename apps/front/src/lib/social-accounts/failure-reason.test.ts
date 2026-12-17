import { describe, expect, test } from 'vitest';

import { socialAccountFailureReasonKey } from './failure-reason';

describe('socialAccountFailureReasonKey', () => {
	test('maps each known code to its sentence key', () => {
		expect(socialAccountFailureReasonKey('aggregator_needs_reconnection')).toBe(
			'posts:social-account-reason-aggregator-needs-reconnection',
		);
		expect(socialAccountFailureReasonKey('aggregator_cannot_post')).toBe(
			'posts:social-account-reason-aggregator-cannot-post',
		);
	});

	test('returns null for a missing or unknown code', () => {
		expect(socialAccountFailureReasonKey(null)).toBeNull();
		expect(socialAccountFailureReasonKey(undefined)).toBeNull();
		expect(socialAccountFailureReasonKey('something_new')).toBeNull();
	});
});
