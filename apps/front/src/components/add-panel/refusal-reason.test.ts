import { expect, test } from 'vitest';

import { shortRefusal } from './refusal-reason';

const t = (key: string, options?: { count: number }) =>
	options ? `${key}:${options.count}` : key;

test('a known code gives « Refused · reason », with the limit when it has one', () => {
	expect(shortRefusal(t, 'add-people', 'already_assigned')).toBe(
		'add-people-refused · refused-already-assigned:0',
	);
	expect(
		shortRefusal(t, 'link-organizations', 'tenant-seat-limit-reached', 5),
	).toBe('link-organizations-refused · refused-seat-limit:5');
});

test('an unknown code, or none, is « Refused » alone, never the raw code', () => {
	expect(shortRefusal(t, 'add-people', 'something-new')).toBe(
		'add-people-refused',
	);
	expect(shortRefusal(t, 'add-people', '')).toBe('add-people-refused');
});
