import { describe, expect, test } from 'vitest';

import { filterLabelOrAll, toggleFilterValue } from './list-types';

describe('toggleFilterValue', () => {
	test('appends a value that is not selected', () => {
		expect(toggleFilterValue(['a'], 'b')).toEqual(['a', 'b']);
	});

	test('removes a value that is already selected', () => {
		expect(toggleFilterValue(['a', 'b'], 'a')).toEqual(['b']);
	});

	test('leaves the input array untouched', () => {
		const values = ['a'];
		expect(toggleFilterValue(values, 'b')).not.toBe(values);
		expect(values).toEqual(['a']);
	});
});

describe('filterLabelOrAll', () => {
	test('shows the all label when nothing is selected', () => {
		expect(filterLabelOrAll([], 'All statuses', String)).toBe('All statuses');
	});

	test('joins the formatted selected values', () => {
		expect(
			filterLabelOrAll(['pending', 'accepted'], 'All', (value) =>
				value.toUpperCase(),
			),
		).toBe('PENDING, ACCEPTED');
	});
});
