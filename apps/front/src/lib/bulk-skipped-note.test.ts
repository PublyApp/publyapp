import { describe, expect, test } from 'vitest';

import { withSkippedNote } from './bulk-skipped-note';

const t = (key: string, options?: Record<string, unknown>): string =>
	`${key}:${String(options?.count)}`;

describe('withSkippedNote', () => {
	test('leaves the sentence alone when nothing is skipped', () => {
		expect(withSkippedNote('Suspend 3?', 0, t)).toBe('Suspend 3?');
	});

	test('adds how many selected items are skipped', () => {
		expect(withSkippedNote('Suspend 8?', 2, t)).toBe(
			'Suspend 8? bulk-selection-skipped:2',
		);
	});
});
