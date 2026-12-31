import { expect, test } from 'vitest';

import { shortRefusal } from './refusal-reason';

const t = (key: string, options?: { count: number }) =>
	options ? `${key}:${options.count}` : key;

test('a known code gives « Refused · reason », with the limit when it has one', () => {
	expect(shortRefusal(t, 'already_assigned')).toBe(
		'refused · refused-already-assigned:0',
	);
	expect(shortRefusal(t, 'tenant-seat-limit-reached', 5)).toBe(
		'refused · refused-seat-limit:5',
	);
});

test('an unknown code, or none, is « Refused » alone, never the raw code', () => {
	expect(shortRefusal(t, 'something-new')).toBe('refused');
	expect(shortRefusal(t, '')).toBe('refused');
});

test('a seat refusal without its limit is « Refused » alone, not a false number', () => {
	expect(shortRefusal(t, 'tenant-seat-limit-reached')).toBe('refused');
	expect(shortRefusal(t, 'tenant-seat-limit-reached', null)).toBe('refused');
});
