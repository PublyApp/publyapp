import { describe, expect, test } from 'vitest';

import { EMAIL_MAX_LENGTH } from '@org/shared-ts/lib/user-identity-limits';

import { EMAIL_REGEX } from './email-shape';

const addressOfLength = (length: number): string =>
	`${'a'.repeat(length - '@example.com'.length)}@example.com`;

describe('EMAIL_REGEX', () => {
	test('accepts an ordinary address', () => {
		expect(EMAIL_REGEX.test('jane@example.com')).toBe(true);
	});

	test.each(['', 'jane', 'jane@example', 'jane @example.com', '@example.com'])(
		'rejects %j',
		(value) => {
			expect(EMAIL_REGEX.test(value)).toBe(false);
		},
	);

	test.each([
		'jean,dupont@x.fr',
		'a;b@x.fr',
		'<a>@x.fr',
		'a(b)@x.fr',
		'a"b@x.fr',
		'a..b@x.fr',
		'.a@x.fr',
		'a.@x.fr',
		'a@x..fr',
		'a@.x.fr',
	])('rejects an address the API refuses: %j', (value) => {
		expect(EMAIL_REGEX.test(value)).toBe(false);
	});

	test.each(['é@x.fr', 'jean.dupont+x@mail.x.fr', "o'brien@x.co"])(
		'accepts %j',
		(value) => {
			expect(EMAIL_REGEX.test(value)).toBe(true);
		},
	);

	test('stays fast on a long almost-valid input', () => {
		const started = Date.now();
		EMAIL_REGEX.test(`${'a.'.repeat(120)}@${'b.'.repeat(120)}!`);
		expect(Date.now() - started).toBeLessThan(200);
	});

	test('accepts an address of exactly the shared limit and rejects one more character', () => {
		expect(EMAIL_REGEX.test(addressOfLength(EMAIL_MAX_LENGTH))).toBe(true);
		expect(EMAIL_REGEX.test(addressOfLength(EMAIL_MAX_LENGTH + 1))).toBe(false);
	});
});
