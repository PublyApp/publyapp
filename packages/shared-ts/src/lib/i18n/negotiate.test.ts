import { describe, expect, test } from 'vitest';

import { negotiateLanguage } from './shared';

describe('negotiateLanguage', () => {
	test.each([
		['fr', 'fr'],
		['fr-CA,fr;q=0.9,en;q=0.8', 'fr'],
		['en-US,en;q=0.9,fr;q=0.95', 'en'],
		['de;q=0.9,fr;q=0.5', 'fr'],
		['FR-fr', 'fr'],
	])('%s -> %s', (header, expected) => {
		expect(negotiateLanguage(header)).toBe(expected);
	});

	test.each([
		[undefined],
		[null],
		[''],
		['*'],
		['de,es;q=0.8'],
		['fr;q=0'],
		['fr;q=abc,;;,'],
	])('returns null for %j', (header) => {
		expect(negotiateLanguage(header)).toBeNull();
	});
});
