/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, test } from 'vitest';
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type {
	NetworkFailure,
	ProblemFailure,
	UnknownFailure,
} from '@org/shared-ts/lib/api-failure/types';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { registerBrowserI18n } from './browser-i18n';
import {
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from './localized-failure-message';

const GENERIC_FR = "Une erreur s'est produite";

const useLanguage = (language: SupportedLanguage) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	registerBrowserI18n(
		createI18nFromResources(
			language,
			['common', 'response-message', 'validation'],
			{
				[language]: {
					common: resource.common,
					validation: resource.validation,
					'response-message': resource['response-message'],
				},
			},
		),
	);
};

const problem = (
	translationKey: string | undefined,
	detail: string,
): ProblemFailure => ({
	kind: 'problem',
	status: 400,
	translationKey,
	detail,
	title: 'API title',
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
		[
			'publish-live-publication-exists',
			'Some accounts already hold a live publication for this post',
			'Certains comptes ont déjà une publication en cours ou programmée pour ce post',
		],
	])('shows %s in French', (key, detail, expected) => {
		useLanguage('fr');

		expect(getLocalizedFailureMessage(problem(key, detail))).toBe(expected);
	});

	test('says the connection dropped in English, not the browser message', () => {
		useLanguage('en');

		expect(
			getLocalizedFailureMessage({
				kind: 'network',
				message: 'Failed to fetch',
			}),
		).toBe(resourceEN.common['mutation-network-failure']);
	});

	test('says our own sentence for a known key in English, whatever the API detail', () => {
		useLanguage('en');

		expect(
			getLocalizedFailureMessage(
				problem('invitation-already-accepted', 'Something else from the API'),
			),
		).toBe('Accepted invitations cannot be revoked');
	});

	test.each([
		['a key nobody translated', 'brand-new-refusal'],
		['a generic status key', 'forbidden'],
		['no key at all', undefined],
	])('shows the API detail in English for %s', (_label, key) => {
		useLanguage('en');

		expect(
			getLocalizedFailureMessage(problem(key, 'English from the API')),
		).toBe('English from the API');
	});

	test.each([
		['a key nobody translated', 'brand-new-refusal'],
		['a generic status key', 'forbidden'],
		['a generic validation key', 'request-body-validation-failed'],
		['no key at all', undefined],
	])(
		'says the screen sentence in French for %s, never the API English',
		(_label, key) => {
			useLanguage('fr');

			expect(
				getLocalizedFailureMessage(problem(key, 'English from the API'), {
					fallback: 'Impossible d’enregistrer',
				}),
			).toBe('Impossible d’enregistrer');
			expect(
				getLocalizedFailureMessage(problem(key, 'English from the API')),
			).toBe(GENERIC_FR);
		},
	);

	test('says a dropped connection in one French sentence', () => {
		useLanguage('fr');
		const failure: NetworkFailure = {
			kind: 'network',
			message: 'Failed to fetch',
		};

		expect(getLocalizedFailureMessage(failure, { fallback: 'x' })).toBe(
			resourceFR.common['mutation-network-failure'],
		);
	});

	test('says the screen sentence in French for an unclassified error', () => {
		useLanguage('fr');
		const failure: UnknownFailure = {
			kind: 'unknown',
			message: 'TypeError: x',
		};

		expect(getLocalizedFailureMessage(failure, { fallback: 'Oups' })).toBe(
			'Oups',
		);
		expect(getLocalizedFailureMessage(failure)).toBe(GENERIC_FR);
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

	test('says the code sentence for a field with an error code', () => {
		useLanguage('fr');
		const error = validationError({
			translationKey: 'request-body-validation-failed',
			errors: { email: ['Invalid email address'] },
			errorCodes: { email: [{ code: 'email', params: {} }] },
		});

		expect(toLocalizedFailure(error)).toMatchObject({
			fieldErrors: {
				email: [expect.not.stringContaining('Invalid email address')],
			},
		});
	});

	test('never copies a generic key onto a field: the generic not-valid sentence', () => {
		useLanguage('fr');
		const error = validationError({
			translationKey: 'request-body-validation-failed',
			errors: { name: ['Name is required'] },
		});

		expect(toLocalizedFailure(error)).toMatchObject({
			fieldErrors: { name: [resourceFR.validation.invalid] },
		});
	});

	test.each([
		['an English UI', 'en', {}],
		[
			'a field named by an address, which the address refusal words',
			'fr',
			{
				translationKey: 'user-already-exists',
				errors: { 'a@b.co': ['a@b.co: User already exists'] },
			},
		],
	] as const)('keeps the server text for %s', (_label, language, overrides) => {
		useLanguage(language);
		const error = validationError(overrides);

		expect(toLocalizedFailure(error)).toEqual(toApiFailure(error));
	});

	test('a refusal that names several fields says the not-valid sentence on each, not the API English', () => {
		useLanguage('fr');
		const error = validationError({ errors: { code: ['one'], name: ['two'] } });

		expect(toLocalizedFailure(error)).toMatchObject({
			fieldErrors: {
				code: [resourceFR.validation.invalid],
				name: [resourceFR.validation.invalid],
			},
		});
	});
});
