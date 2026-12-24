/**
 * @vitest-environment jsdom
 */
import { createRequire } from 'node:module';

import { JsonParseNode } from '@microsoft/kiota-serialization-json';
import {
	createDefaultSerovalPlugins,
	makeSerovalPlugin,
} from '@tanstack/router-core/ssr/client';
import { renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test, vi } from 'vitest';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { startInstance } from '~/start';

import {
	createAppProblemDetailsFromDiscriminatorValue,
	createValidationProblemDetailsFromDiscriminatorValue,
} from '@org/client-ts/models/index';
import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { applyValidationFailure } from '../forms/apply-validation-failure';
import { ServerFailure, throwServerFailure } from './server-failure';
import {
	sanitizedErrorAdapter,
	serializationAdapters,
	serverFailureAdapter,
} from './server-failure-adapter';

vi.unmock('react-i18next');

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
	...(adapters ? serializationAdapters.map(makeSerovalPlugin) : []),
	...createDefaultSerovalPlugins(),
];

// What Start does with a server function's thrown error, then the client's read.
const wireOf = async (error: unknown, adapters: boolean) =>
	JSON.stringify(
		await seroval.toCrossJSONAsync(
			{ error },
			{ refs: new Map(), plugins: startPlugins(adapters) },
		),
	);

const overTheWire = async (error: unknown, adapters: boolean) => {
	const wire = await wireOf(error, adapters);
	const received = seroval.fromCrossJSON(JSON.parse(wire), {
		plugins: startPlugins(adapters),
	});
	return received.error;
};

// A 422 body parsed by the generated Kiota deserializer, as the client throws it
// (the field names end up under `errors.additionalData`).
const kiota422 = (
	errors: Record<string, string[]>,
	errorCodes?: Record<string, unknown[]>,
) => {
	const problem = new JsonParseNode({
		title: 'Validation',
		status: 422,
		detail: 'Request body validation failed',
		errors,
		errorCodes,
	}).getObjectValue(createValidationProblemDetailsFromDiscriminatorValue);
	return Object.assign(new Error('Request body validation failed'), problem, {
		responseStatusCode: 422,
	});
};

// What a server function does with it.
const thrown422 = (
	errors: Record<string, string[]>,
	errorCodes?: Record<string, unknown[]>,
) => {
	try {
		throwServerFailure(kiota422(errors, errorCodes), 'fallback');
	} catch (error) {
		return error;
	}
};

const fieldMessages = (error: unknown, fields: readonly string[]) => {
	const messages = new Map<string, string>();
	const mapped = applyValidationFailure(
		toApiFailure(error),
		fields,
		(f, e) => {
			messages.set(f, e.message);
		},
		({ code, params }) => `${code} ${JSON.stringify(params)}`,
	);
	expect(mapped).toBe(true);
	return Object.fromEntries(messages);
};

test('start.ts registers the ServerFailure adapter', async () => {
	const options = await startInstance.getOptions();

	expect(options.serializationAdapters).toEqual([
		serverFailureAdapter,
		sanitizedErrorAdapter,
	]);
});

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

	test('login: the field error code survives the server function and is translated', async () => {
		const received = await overTheWire(
			thrown422(
				{ Password: ['Password must be at least 12 characters long'] },
				{ Password: [{ code: 'min_length', params: { min: '12' } }] },
			),
			true,
		);

		expect(fieldMessages(received, ['email', 'password'])).toEqual({
			password: 'min_length {"min":"12"}',
		});
	});

	test('staff identity (browser calls the API directly): the Kiota error maps under the first name field', () => {
		const received = kiota422({ FirstName: ['required'] });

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

describe('any other Error leaving the server', () => {
	const internal = 'connect ECONNREFUSED internal-db.corp.local:5432';

	test('a plain Error (server function, SSR loader) reaches the wire without its message', async () => {
		const wire = await wireOf(new Error(internal), true);

		expect(wire).not.toContain('internal-db');
		const received = await overTheWire(new Error(internal), true);
		expect(received).toBeInstanceOf(ServerFailure);
		expect(received).toMatchObject({ status: 500 });
		expect((received as ServerFailure).traceId).toMatch(/^front-/);
	});

	test('a validation Error keeps its field errors and codes through the sanitizing net', async () => {
		const received = await overTheWire(
			kiota422(
				{ Password: ['too short'] },
				{ Password: [{ code: 'min_length', params: { min: '12' } }] },
			),
			true,
		);

		expect(toApiFailure(received)).toMatchObject({
			kind: 'validation',
			fieldErrors: { password: ['too short'] },
			fieldErrorCodes: {
				password: [{ code: 'min_length', params: { min: '12' } }],
			},
		});
	});

	test('an errored query dehydrated for SSR reaches the wire without its message', async () => {
		const dehydrated = {
			state: { status: 'error', error: new Error(internal) },
		};

		expect(await wireOf(dehydrated, true)).not.toContain('internal-db');
	});

	test('an Error carrying a status keeps no message either', async () => {
		const error = Object.assign(new Error(internal), {
			responseStatusCode: 502,
		});

		expect(await wireOf(error, true)).not.toContain('internal-db');
	});

	test('network and abort failures stay on the default plugin, message untouched', async () => {
		const network = await overTheWire(new TypeError('fetch failed'), true);
		const abort = await overTheWire(
			Object.assign(new Error('The operation was aborted'), {
				name: 'AbortError',
			}),
			true,
		);

		expect(network).not.toBeInstanceOf(ServerFailure);
		expect(network).toMatchObject({ message: 'fetch failed' });
		expect(abort).not.toBeInstanceOf(ServerFailure);
		expect(abort).toMatchObject({ message: 'The operation was aborted' });
	});
});

// The 400 the API sends when an organisation is full, as the browser's Kiota client throws it,
// then through a server function.
const thrownFullOrganisation = () => {
	const problem = new JsonParseNode({
		title: 'Bad Request',
		status: 400,
		detail: 'Limit of 5 people reached',
		translationKey: 'tenant-seat-limit-reached',
		limit: 5,
	}).getObjectValue(createAppProblemDetailsFromDiscriminatorValue);
	try {
		return throwServerFailure(
			Object.assign(new Error('Limit of 5 people reached'), problem, {
				responseStatusCode: 400,
			}),
			'fallback',
		);
	} catch (error) {
		return error;
	}
};

describe('a limit in the problem reaches the sentence', () => {
	test('a full organisation: the acceptance 400 ends on the French sentence', async () => {
		const received = await overTheWire(thrownFullOrganisation(), true);

		const i18n = createI18nFromResources('fr', ['response-message'], {
			fr: { 'response-message': resourceFR['response-message'] },
		});
		const translate = renderHook(() => useResponseMessageTranslator(), {
			wrapper: ({ children }) =>
				createElement(I18nextProvider, { i18n }, children),
		}).result.current;
		const failure = toApiFailure(received);
		expect(failure).toMatchObject({
			kind: 'problem',
			extensions: { limit: 5 },
		});
		const extensions = failure.kind === 'problem' ? failure.extensions : {};
		expect(translate('tenant-seat-limit-reached', extensions ?? {})).toBe(
			'Limite de 5 personnes atteinte',
		);
	});
});
