import { describe, expect, test } from 'vitest';

import { socialAccountFailureReason } from './failure-reason';

describe('socialAccountFailureReason', () => {
	test('maps each known code to its copy', () => {
		expect(socialAccountFailureReason('aggregator_needs_reconnection')).toEqual(
			{
				sentenceKey: 'social-accounts:reason-aggregator-needs-reconnection',
				titleKey: null,
				canReconnect: true,
			},
		);
		expect(socialAccountFailureReason('aggregator_cannot_post')).toMatchObject({
			sentenceKey: 'social-accounts:reason-aggregator-cannot-post',
			canReconnect: false,
		});
	});

	test('returns undefined for a missing or unknown code', () => {
		expect(socialAccountFailureReason(null)).toBeUndefined();
		expect(socialAccountFailureReason(undefined)).toBeUndefined();
		expect(socialAccountFailureReason('something_new')).toBeUndefined();
	});
});
