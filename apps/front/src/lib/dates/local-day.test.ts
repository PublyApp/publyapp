import { describe, expect, test } from 'vitest';

import { msUntilNextLocalMidnight, startOfLocalDay } from './local-day';

describe('local day helpers', () => {
	test('startOfLocalDay drops the time of day', () => {
		expect(startOfLocalDay(new Date(2026, 5, 3, 17, 45, 10))).toBe(
			new Date(2026, 5, 3).getTime(),
		);
	});

	test('msUntilNextLocalMidnight counts to the next local midnight', () => {
		expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 23, 59, 0))).toBe(
			60_000,
		);
	});
});
