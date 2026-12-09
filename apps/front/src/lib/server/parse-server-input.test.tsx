/**
 * @vitest-environment jsdom
 */
// #2675: a server function's zod failure carries the same codes and params as
// the API's 422 (#2672), so the same translator shows the same sentence.
import { renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

vi.unmock('react-i18next');
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { EMITTED_CODES, parseServerInput } from './parse-server-input';
import { ServerFailure } from './server-failure';

const catchFailure = (schema: z.ZodType, input: unknown): ServerFailure => {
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

const codesOf = (schema: z.ZodType, input: unknown) =>
	catchFailure(schema, input).errorCodes;

const translatorFor = (language: SupportedLanguage) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	const i18n = createI18nFromResources(language, ['validation'], {
		[language]: { validation: resource.validation },
	});
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(I18nextProvider, { i18n }, children);
	return renderHook(() => useFieldErrorTranslator(), { wrapper }).result
		.current;
};

// The emitted codes need a sentence in each language (plural keys carry a
// `_one` / `_other` suffix), as the API's ValidationErrorCodesSpec pins for C#.
const catalogueCodes = (catalogue: Record<string, unknown>) =>
	new Set(
		Object.keys(catalogue).map((key) => key.replace(/_(one|other)$/, '')),
	);

describe('emitted codes', () => {
	test.each([
		['en', resourceEN],
		['fr', resourceFR],
	])('each has a sentence in %s', (_language, resource) => {
		const known = catalogueCodes(resource.validation);
		expect(Object.values(EMITTED_CODES).filter((c) => !known.has(c))).toEqual(
			[],
		);
	});
});

describe('parseServerInput', () => {
	test('returns the parsed data when valid', () => {
		const input = { name: 'abcd' };
		expect(parseServerInput(z.object({ name: z.string() }), input)).toEqual(
			input,
		);
	});

	test('throws a 422 whose code word replaces any raw zod text', () => {
		const failure = catchFailure(z.object({ name: z.string().min(3) }), {
			name: 'ab',
		});
		expect(failure.status).toBe(422);
		expect(failure.errors).toEqual({ name: ['min_length'] });
		expect(JSON.stringify(failure)).not.toContain('too_small');
	});

	test.each([
		[
			'required (missing)',
			z.object({ a: z.string() }),
			{},
			{ a: [['required', {}]] },
		],
		[
			'required (blank)',
			z.object({ a: z.string().min(1) }),
			{ a: '' },
			{ a: [['required', {}]] },
		],
		['email', z.object({ a: z.email() }), { a: 'x' }, { a: [['email', {}]] }],
		[
			'min_length',
			z.object({ a: z.string().min(3) }),
			{ a: 'ab' },
			{ a: [['min_length', { min: '3' }]] },
		],
		[
			'max_length',
			z.object({ a: z.string().max(2) }),
			{ a: 'abc' },
			{ a: [['max_length', { max: '2' }]] },
		],
		[
			'exact_length',
			z.object({ a: z.string().length(4) }),
			{ a: 'ab' },
			{ a: [['exact_length', { length: '4' }]] },
		],
		[
			'format',
			z.object({ a: z.string().regex(/^\d+$/) }),
			{ a: 'x' },
			{ a: [['format', {}]] },
		],
		[
			'greater_than',
			z.object({ a: z.number().gt(5) }),
			{ a: 1 },
			{ a: [['greater_than', { value: '5' }]] },
		],
		[
			'greater_than_or_equal',
			z.object({ a: z.number().min(5) }),
			{ a: 1 },
			{ a: [['greater_than_or_equal', { value: '5' }]] },
		],
		[
			'less_than',
			z.object({ a: z.number().lt(5) }),
			{ a: 9 },
			{ a: [['less_than', { value: '5' }]] },
		],
		[
			'less_than_or_equal',
			z.object({ a: z.number().max(5) }),
			{ a: 9 },
			{ a: [['less_than_or_equal', { value: '5' }]] },
		],
		[
			'invalid (wrong type)',
			z.object({ a: z.number() }),
			{ a: 'x' },
			{ a: [['invalid', {}]] },
		],
		[
			'root (non-object body)',
			z.object({ a: z.string() }),
			null,
			{ root: [['invalid', {}]] },
		],
	])('%s', (_name, schema, input, expected) => {
		const asCodes = Object.fromEntries(
			Object.entries(expected).map(([field, codes]) => [
				field,
				codes.map(([code, params]) => ({ code, params })),
			]),
		);
		expect(codesOf(schema, input)).toEqual(asCodes);
	});

	test('a null field is missing, like the API NotNull', () => {
		expect(codesOf(z.object({ a: z.string() }), { a: null })).toEqual({
			a: [{ code: 'required', params: {} }],
		});
	});

	test('reads back as the API validation failure, codes included', () => {
		const failure = toApiFailure(
			catchFailure(z.object({ name: z.string().min(3) }), { name: 'ab' }),
		);
		expect(failure).toMatchObject({
			kind: 'validation',
			status: 422,
			fieldErrorCodes: { name: [{ code: 'min_length', params: { min: '3' } }] },
		});
	});

	test('round-trips through the real translator into French', () => {
		const schema = z.object({
			email: z.email(),
			password: z.string().min(12),
			name: z.string(),
		});
		const failure = toApiFailure(
			catchFailure(schema, { email: 'x', password: 'abc' }),
		);
		const messages: Record<string, string> = {};
		applyValidationFailure(
			failure,
			['email', 'password', 'name'],
			(field, { message }) => {
				messages[field] = message;
			},
			translatorFor('fr'),
		);
		expect(messages).toEqual({
			email: 'Saisissez une adresse e-mail valide.',
			password: 'Au moins 12 caractères.',
			name: 'Ce champ est obligatoire.',
		});
	});
});
