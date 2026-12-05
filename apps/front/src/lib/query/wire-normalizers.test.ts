import { describe, expect, test } from 'vitest';

import { toTrimmedOrNull } from './wire-normalizers';

describe('toTrimmedOrNull', () => {
	test('trims a padded string', () => {
		expect(toTrimmedOrNull('  posts  ')).toBe('posts');
	});

	test('keeps a string that needs no trimming', () => {
		expect(toTrimmedOrNull('posts')).toBe('posts');
	});

	test('returns null for a blank string', () => {
		expect(toTrimmedOrNull('')).toBeNull();
		expect(toTrimmedOrNull('   ')).toBeNull();
	});

	test('returns null for an absent or non-string value', () => {
		expect(toTrimmedOrNull(undefined)).toBeNull();
		expect(toTrimmedOrNull(null)).toBeNull();
		expect(toTrimmedOrNull(42)).toBeNull();
	});
});
