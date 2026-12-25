/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, test } from 'vitest';
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ProblemFailure } from '@org/shared-ts/lib/api-failure/types';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { registerBrowserI18n } from './browser-i18n';
import {
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from './localized-failure-message';

const useLanguage = (language: SupportedLanguage) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	registerBrowserI18n(
		createI18nFromResources(language, ['common', 'response-message'], {
			[language]: {
				common: resource.common,
				'response-message': resource['response-message'],
			},
		}),
	);
};

const problem = (translationKey: string, detail: string): ProblemFailure => ({
	kind: 'problem',
	status: 400,
	translationKey,
	detail,
	title: undefined,
});

/** What a refused request throws: a problem with field errors and, maybe, codes. */
const validationError = (overrides: Record<string, unknown>) => ({
	status: 422,
	title: 'Validation failed',
	detail: 'This workspace code is already taken',
	translationKey: 'code-already-taken',
	errors: { code: ['This workspace code is already taken'] },
	...overrides,
});

afterEach(() => {
	registerBrowserI18n(undefined);
});

describe('getLocalizedFailureMessage', () => {
	test.each([
		['user-suspended', 'User is suspended', 'Utilisateur suspendu'],
		['user-already-exists', 'User already exists', 'Utilisateur déjà existant'],
	])('shows %s in French', (key, detail, expected) => {
		useLanguage('fr');

		expect(getLocalizedFailureMessage(problem(key, detail))).toBe(expected);
	});

	test('shows the API detail in English', () => {
		useLanguage('en');

		expect(
			getLocalizedFailureMessage(
				problem('user-suspended', 'User is suspended'),
			),
		).toBe('User is suspended');
	});

	test('says an error occurred in French for a key nobody translated', () => {
		useLanguage('fr');

		expect(
			getLocalizedFailureMessage(problem('brand-new-refusal', 'Brand new')),
		).toBe("Une erreur s'est produite");
	});

	test('keeps the detail when no language is registered yet (server render)', () => {
		expect(
			getLocalizedFailureMessage(
				problem('user-suspended', 'User is suspended'),
			),
		).toBe('User is suspended');
	});

	test('a translator given by the caller wins', () => {
		useLanguage('fr');

		expect(
			getLocalizedFailureMessage(problem('user-suspended', 'x'), {
				translate: () => 'caller text',
			}),
		).toBe('caller text');
	});
});

describe('toLocalizedFailure', () => {
	test('puts the handler-built field message in French', () => {
		useLanguage('fr');

		expect(toLocalizedFailure(validationError({}))).toMatchObject({
			fieldErrors: { code: ["Ce code d'espace de travail est déjà pris"] },
		});
	});

	test.each([
		['an English UI', 'en', {}],
		[
			'a field the API sent a code for',
			'fr',
			{ errorCodes: { code: [{ code: 'taken', params: {} }] } },
		],
		[
			'a refusal that names several fields',
			'fr',
			{ errors: { code: ['one'], name: ['two'] } },
		],
		[
			'a field named by an address, which the address refusal words',
			'fr',
			{
				translationKey: 'user-already-exists',
				errors: { 'a@b.co': ['a@b.co: User already exists'] },
			},
		],
		[
			'the detail behind a generic status key',
			'fr',
			{
				translationKey: 'unprocessable-entity',
				errors: { name: ['Name is too short'] },
			},
		],
	] as const)('keeps the server text for %s', (_label, language, overrides) => {
		useLanguage(language);
		const error = validationError(overrides);

		expect(toLocalizedFailure(error)).toEqual(toApiFailure(error));
	});
});
