import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import {
	EMAIL_MAX_LENGTH,
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '../lib/user-identity-limits';
import { createZodI18n } from '../lib/zod/zod-i18n';
import {
	getEmailFieldSchema,
	getEmailFieldSchemaWithMessage,
	getEmailLookupFieldSchemaWithMessage,
	getLoginSchema,
	getRegisterSchema,
	getVerifyEmailSchema,
} from './auth.validations';

const firstIssueMessage = (
	schema: z.ZodType,
	input: unknown,
): string | undefined => {
	const result = schema.safeParse(input);
	return result.success ? undefined : result.error.issues[0]?.message;
};

const emailOfLength = (length: number): string =>
	`${'a'.repeat(length - '@example.com'.length)}@example.com`;

describe('getEmailFieldSchema (shared contract rule)', () => {
	const schema = getEmailFieldSchema(z);

	test('accepts a valid e-mail address', () => {
		expect(schema.safeParse('user@example.com').success).toBe(true);
	});

	test('rejects a malformed address', () => {
		expect(schema.safeParse('not-an-email').success).toBe(false);
	});

	test('rejects a blank address', () => {
		expect(schema.safeParse('').success).toBe(false);
	});

	test('rejects a whitespace-only address', () => {
		expect(schema.safeParse('   ').success).toBe(false);
	});

	test('accepts exactly the limit and rejects one more', () => {
		expect(schema.safeParse(emailOfLength(EMAIL_MAX_LENGTH)).success).toBe(
			true,
		);
		expect(schema.safeParse(emailOfLength(EMAIL_MAX_LENGTH + 1)).success).toBe(
			false,
		);
	});

	test('does not trim surrounding whitespace', () => {
		expect(schema.safeParse(' user@example.com ').success).toBe(false);
	});
});

describe('getEmailFieldSchemaWithMessage (translated form rule)', () => {
	const message = 'translated e-mail message';
	const schema = getEmailFieldSchemaWithMessage(z, message);

	test('accepts a valid e-mail address', () => {
		expect(schema.safeParse('user@example.com').success).toBe(true);
	});

	test('uses the caller message for a blank address', () => {
		expect(firstIssueMessage(schema, '')).toBe(message);
	});

	test('uses the caller message for a malformed address', () => {
		expect(firstIssueMessage(schema, 'not-an-email')).toBe(message);
	});

	test('uses the caller message for a whitespace-only address', () => {
		expect(firstIssueMessage(schema, '   ')).toBe(message);
	});

	test('accepts exactly the limit and rejects one more with the length rule', () => {
		expect(schema.safeParse(emailOfLength(EMAIL_MAX_LENGTH)).success).toBe(
			true,
		);
		const messageFor121 = firstIssueMessage(
			schema,
			emailOfLength(EMAIL_MAX_LENGTH + 1),
		);
		expect(messageFor121).toBeDefined();
		expect(messageFor121).not.toBe(message);
	});

	test('does not trim surrounding whitespace', () => {
		expect(firstIssueMessage(schema, ' user@example.com ')).toBe(message);
	});
});

describe('getRegisterSchema name bounds', () => {
	const base = { email: 'a@b.co', password: 'a-long-enough-password-1' };
	const parse = (firstName: string, lastName: string) =>
		getRegisterSchema(
			createZodI18n({ i18n: { getFixedT: () => (key: string) => key } }),
		).safeParse({ ...base, firstName, lastName });

	test('accepts names of exactly the shared limit', () => {
		expect(
			parse('a'.repeat(FIRST_NAME_MAX_LENGTH), 'b'.repeat(LAST_NAME_MAX_LENGTH))
				.success,
		).toBe(true);
	});

	test('rejects a first name over the shared limit', () => {
		expect(parse('a'.repeat(FIRST_NAME_MAX_LENGTH + 1), 'Ok').success).toBe(
			false,
		);
	});

	test('rejects a last name over the shared limit', () => {
		expect(parse('Ok', 'b'.repeat(LAST_NAME_MAX_LENGTH + 1)).success).toBe(
			false,
		);
	});
});

describe('looking an address up never refuses a stored one', () => {
	const zodI18n = createZodI18n({
		i18n: { getFixedT: () => (key: string) => key },
	});
	const long = emailOfLength(EMAIL_MAX_LENGTH + 6);

	test('sign in accepts an address over the write limit', () => {
		expect(
			getLoginSchema(zodI18n).safeParse({
				email: long,
				password: 'a-long-enough-password-1',
			}).success,
		).toBe(true);
	});

	test('verify and the form variant accept it too', () => {
		expect(
			getVerifyEmailSchema(zodI18n).safeParse({ email: long }).success,
		).toBe(true);
		expect(
			getEmailLookupFieldSchemaWithMessage(z, 'bad').safeParse(long).success,
		).toBe(true);
	});

	test('sign up still refuses it', () => {
		expect(
			getRegisterSchema(zodI18n).safeParse({
				email: long,
				password: 'a-long-enough-password-1',
				firstName: 'Ok',
				lastName: 'Ok',
			}).success,
		).toBe(false);
	});

	test.each([
		'rené.lefèvre@orange.fr',
		'jean@société.fr',
		'иван@пример.рф',
		'用户@例子.中国',
		'user@example.xn--p1ai',
	])('sign in accepts the address the import accepts: %s', (email) => {
		expect(
			getLoginSchema(zodI18n).safeParse({
				email,
				password: 'a-long-enough-password-1',
			}).success,
		).toBe(true);
		expect(
			getEmailLookupFieldSchemaWithMessage(z, 'bad').safeParse(email).success,
		).toBe(true);
	});

	test('a space around the address is dropped, not refused', () => {
		const login = getLoginSchema(zodI18n).safeParse({
			email: ' ada@example.com ',
			password: 'a-long-enough-password-1',
		});
		expect(login.data?.email).toBe('ada@example.com');
		expect(
			getEmailLookupFieldSchemaWithMessage(z, 'bad').parse('ada@example.com '),
		).toBe('ada@example.com');
	});

	test.each(['', 'nope', 'a b@x.fr', 'a@x'])(
		'looking up %j is still refused',
		(email) => {
			expect(
				getEmailLookupFieldSchemaWithMessage(z, 'bad').safeParse(email).success,
			).toBe(false);
		},
	);

	test('a malformed address is still refused when looked up', () => {
		expect(
			getEmailLookupFieldSchemaWithMessage(z, 'bad').safeParse('nope').success,
		).toBe(false);
	});
});
