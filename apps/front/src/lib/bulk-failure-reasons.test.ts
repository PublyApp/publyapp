import { describe, expect, test } from 'vitest';

import { bulkFailureReasons } from './bulk-failure-reasons';

const t = (key: string, options?: Record<string, unknown>): string =>
	`${typeof options?.ns === 'string' ? options.ns : 'none'}:${key}`;

describe('bulkFailureReasons', () => {
	test('translates a response key and drops duplicates', () => {
		expect(
			bulkFailureReasons(
				[{ errorKey: 'tenant-not-found' }, { errorKey: 'tenant-not-found' }],
				t,
			),
		).toEqual(['response-message:tenant-not-found']);
	});

	test('a reason without a key shows the screen sentence, never server text', () => {
		expect(
			bulkFailureReasons(
				[{ errorKey: null }, { errorKey: undefined }, { errorKey: '' }],
				t,
			),
		).toEqual(['none:bulk-reason-unknown']);
	});
});
