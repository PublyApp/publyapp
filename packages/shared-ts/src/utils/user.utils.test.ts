import { describe, expect, test } from 'vitest';

import { getUserDisplayName, getUserFullName } from './user.utils';

describe('getUserDisplayName', () => {
	test('uses the full name when the person has one', () => {
		expect(
			getUserDisplayName({
				firstName: 'Ada',
				lastName: 'Lovelace',
				email: 'ada@example.com',
			}),
		).toBe('Ada Lovelace');
	});

	test('falls back to the email when the name is missing', () => {
		expect(getUserDisplayName({ email: 'ada@example.com' })).toBe(
			'ada@example.com',
		);
		expect(
			getUserDisplayName({
				firstName: '',
				lastName: '',
				email: 'ada@example.com',
			}),
		).toBe('ada@example.com');
		expect(
			getUserDisplayName({
				firstName: '   ',
				lastName: null,
				email: 'ada@example.com',
			}),
		).toBe('ada@example.com');
	});

	test('uses the caller fallback when there is neither a name nor an email', () => {
		expect(getUserDisplayName({}, 'user-42')).toBe('user-42');
		expect(getUserDisplayName({ email: null }, 'user-42')).toBe('user-42');
	});

	test('does not use the fallback when an email exists', () => {
		expect(getUserDisplayName({ email: 'ada@example.com' }, 'user-42')).toBe(
			'ada@example.com',
		);
	});

	test('returns an empty string when nothing is available', () => {
		expect(getUserDisplayName({})).toBe('');
	});

	test('builds on the same trimmed full name as getUserFullName', () => {
		const person = { firstName: '  Ada ', lastName: ' Lovelace ', email: '' };
		expect(getUserDisplayName(person)).toBe(getUserFullName(person));
	});
});
