import { describe, expect, test } from 'vitest';

import { bulkFailureReasons } from './bulk-failure-reasons';

const t = (key: string, options?: Record<string, unknown>): string =>
	`${typeof options?.ns === 'string' ? options.ns : 'none'}:${key}`;
const exists = (key: string): boolean => key !== 'tenant-brand-new-reason';

describe('bulkFailureReasons', () => {
	test('translates a response key and drops duplicates', () => {
		expect(
			bulkFailureReasons(
				[{ errorKey: 'tenant-not-found' }, { errorKey: 'tenant-not-found' }],
				t,
				exists,
			),
		).toEqual(['response-message:tenant-not-found']);
	});

	test('an item without a key adds no line', () => {
		expect(
			bulkFailureReasons(
				[{ errorKey: null }, { errorKey: undefined }, { errorKey: '' }],
				t,
				exists,
			),
		).toEqual([]);
	});

	test('a key this page does not know adds no line, never the raw key', () => {
		expect(
			bulkFailureReasons(
				[
					{ errorKey: 'tenant-brand-new-reason' },
					{ errorKey: 'tenant-not-found' },
				],
				t,
				exists,
			),
		).toEqual(['response-message:tenant-not-found']);
	});
});
