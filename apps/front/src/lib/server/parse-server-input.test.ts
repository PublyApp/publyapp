import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { parseServerInput } from './parse-server-input';
import { ServerFailure } from './server-failure';

const schema = z.object({
	email: z.email(),
	password: z.string().min(1),
	name: z.string().min(3).max(5),
	age: z.number(),
});

const catchFailure = (input: unknown): ServerFailure => {
	try {
		parseServerInput(schema, input);
	} catch (error) {
		if (error instanceof ServerFailure) {
			return error;
		}
		throw error;
	}
	throw new Error('expected parseServerInput to throw');
};

describe('parseServerInput', () => {
	test('returns the parsed data when valid', () => {
		const input = { email: 'a@b.co', password: 'x', name: 'abcd', age: 3 };
		expect(parseServerInput(schema, input)).toEqual(input);
	});

	test('throws a 422 ServerFailure whose field errors are API-style codes, never raw zod JSON', () => {
		const failure = catchFailure({
			email: 'nope',
			password: '',
			name: 'ab',
			age: 'x',
		});

		expect(failure.status).toBe(422);
		expect(failure.errors).toEqual({
			email: ['email'],
			password: ['required'],
			name: ['min_length'],
			age: ['invalid'],
		});
		expect(JSON.stringify(failure)).not.toContain('too_small');
		expect(failure.detail).not.toContain('[');
	});

	test('maps a missing field to required and too long to max_length', () => {
		expect(catchFailure({ email: 'a@b.co', name: 'abcdefg' }).errors).toEqual({
			password: ['required'],
			name: ['max_length'],
			age: ['required'],
		});
	});

	test('a non-object body lands under the root key', () => {
		expect(catchFailure(null).errors).toEqual({ root: ['invalid'] });
	});

	test('reads back as the same validation failure an API 422 gives', () => {
		const failure = toApiFailure(catchFailure({ email: 'a@b.co' }));
		expect(failure).toMatchObject({
			kind: 'validation',
			status: 422,
			fieldErrors: { password: ['required'], name: ['required'] },
		});
	});
});
