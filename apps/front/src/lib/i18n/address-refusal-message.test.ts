import { describe, expect, test } from 'vitest';
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import type { ValidationFailure } from '@org/shared-ts/lib/api-failure/types';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { getAddressRefusalMessage } from './address-refusal-message';

const messageIn = (
	language: SupportedLanguage,
	translationKey: string,
	fieldErrors: ValidationFailure['fieldErrors'],
) => {
	const resource = language === 'en' ? resourceEN : resourceFR;
	const i18n = createI18nFromResources(
		language,
		['common', 'response-message'],
		{
			[language]: {
				common: resource.common,
				'response-message': resource['response-message'],
			},
		},
	);
	return getAddressRefusalMessage(
		{
			kind: 'validation',
			status: 422,
			translationKey,
			detail: undefined,
			title: undefined,
			fieldErrors,
		},
		(key, options) => i18n.t(key, options),
	);
};

const REFUSED = {
	'anna@example.com': ['anna@example.com: English text of the API'],
	'bob@example.com': ['bob@example.com: English text of the API'],
};

describe('getAddressRefusalMessage', () => {
	test.each([
		[
			'fr',
			'user-has-staff-account',
			'Cet utilisateur a déjà un compte staff. Les comptes staff et organisation/projet sont mutuellement exclusifs.',
		],
		[
			'fr',
			'too-many-roles-for-invitee',
			'Cette personne invitée a trop de rôles',
		],
		['en', 'too-many-roles-for-invitee', 'This invitee has too many roles'],
		['fr', 'user-already-exists', 'Utilisateur déjà existant'],
		[
			'fr',
			'pending-invitation-exists',
			'Une invitation en attente existe déjà pour cet email',
		],
		['en', 'user-already-exists', 'User already exists'],
		[
			'fr',
			'user-has-tenant-or-project-accounts',
			'Cet utilisateur a déjà des comptes organisation ou projet. Les comptes staff et organisation/projet sont mutuellement exclusifs.',
		],
	] as const)(
		'names the refused addresses and the cause in %s for %s',
		(language, key, cause) => {
			expect(messageIn(language, key, REFUSED)).toBe(
				`anna@example.com, bob@example.com — ${cause}`,
			);
		},
	);

	test('leaves the other refusals alone', () => {
		expect(messageIn('fr', 'code-already-taken', { code: ['taken'] })).toBe(
			undefined,
		);
	});

	test('leaves a refusal keyed by a field name alone', () => {
		expect(
			messageIn('fr', 'too-many-roles-for-invitee', { roleIds: ['too many'] }),
		).toBeUndefined();
	});
});
