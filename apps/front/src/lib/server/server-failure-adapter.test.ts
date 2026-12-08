import { createRequire } from 'node:module';

import {
	createDefaultSerovalPlugins,
	makeSerovalPlugin,
} from '@tanstack/router-core/ssr/client';
import { describe, expect, test } from 'vitest';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { applyValidationFailure } from '../forms/apply-validation-failure';
import { ServerFailure, throwServerFailure } from './server-failure';
import { serverFailureAdapter } from './server-failure-adapter';

// The same seroval the framework's transport runs on (not a direct dependency).
const seroval = createRequire(
	createRequire(import.meta.url).resolve('@tanstack/router-core'),
)('seroval') as {
	toCrossJSONAsync: (
		value: unknown,
		options: { refs: Map<unknown, unknown>; plugins: unknown[] },
	) => Promise<object>;
	fromCrossJSON: (
		value: unknown,
		options: { plugins: unknown[] },
	) => { error: unknown };
};

const startPlugins = (adapters: boolean) => [
	...(adapters ? [makeSerovalPlugin(serverFailureAdapter)] : []),
	...createDefaultSerovalPlugins(),
];

// What Start does with a server function's thrown error, then the client's read.
const overTheWire = async (error: unknown, adapters: boolean) => {
	const wire = JSON.stringify(
		await seroval.toCrossJSONAsync(
			{ error },
			{ refs: new Map(), plugins: startPlugins(adapters) },
		),
	);
	const received = seroval.fromCrossJSON(JSON.parse(wire), {
		plugins: startPlugins(adapters),
	});
	return received.error;
};

// A 422 as the Kiota client surfaces it, thrown the way the server functions do.
const thrown422 = (errors: Record<string, string[]>) => {
	try {
		throwServerFailure(
			{
				status: 422,
				title: 'Validation',
				detail: 'Request body validation failed',
				errors,
			},
			'fallback',
		);
	} catch (error) {
		return error;
	}
};

const fieldMessages = (error: unknown, fields: readonly string[]) => {
	const messages = new Map<string, string>();
	const mapped = applyValidationFailure(toApiFailure(error), fields, (f, e) => {
		messages.set(f, e.message);
	});
	expect(mapped).toBe(true);
	return Object.fromEntries(messages);
};

describe('ServerFailure over the server-function transport', () => {
	test('without the adapter the status and field errors are lost', async () => {
		const received = await overTheWire(thrown422({ Email: ['bad'] }), false);

		expect(toApiFailure(received).kind).toBe('unknown');
	});

	test('keeps status, field errors and keys, and is a ServerFailure again', async () => {
		const received = await overTheWire(
			thrown422({ newPassword: ['too short'] }),
			true,
		);

		expect(received).toBeInstanceOf(ServerFailure);
		const failure = toApiFailure(received);
		expect(failure).toMatchObject({
			kind: 'validation',
			status: 422,
			fieldErrors: { newPassword: ['too short'] },
		});
	});

	test('login: the server message lands under the email field', async () => {
		const received = await overTheWire(
			thrown422({ Email: ['bad email'] }),
			true,
		);

		expect(fieldMessages(received, ['email', 'password'])).toEqual({
			email: 'bad email',
		});
	});

	test('staff identity: the server message lands under the first name field', async () => {
		const received = await overTheWire(
			thrown422({ FirstName: ['required'] }),
			true,
		);

		expect(fieldMessages(received, ['firstName', 'lastName'])).toEqual({
			firstName: 'required',
		});
	});

	test('reset password: a 400 problem keeps its status', async () => {
		const received = await overTheWire(
			new ServerFailure({
				responseStatusCode: 400,
				status: 400,
				title: 'Bad Request',
				detail: 'invalid token',
			}),
			true,
		);

		expect(toApiFailure(received)).toMatchObject({
			kind: 'problem',
			status: 400,
		});
	});
});
