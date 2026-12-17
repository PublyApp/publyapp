/**
 * @vitest-environment jsdom
 */
// #2659: a server field error code reads in the viewer's language, against the
// REAL shipped bundles; a code the catalogue does not know reads as the generic
// sentence, never as the code or the API's English message.
import { renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

import { useFieldErrorTranslator } from './use-field-error-translator';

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

describe('useFieldErrorTranslator', () => {
	test('translates a code with its parameters into French', () => {
		const translate = translatorFor('fr');
		expect(translate({ code: 'min_length', params: { min: '12' } })).toBe(
			'Au moins 12 caractères.',
		);
		expect(translate({ code: 'required', params: {} })).toBe(
			'Ce champ est obligatoire.',
		);
	});

	test('uses the singular form for a count of one', () => {
		expect(
			translatorFor('fr')({ code: 'min_length', params: { min: '1' } }),
		).toBe('Au moins 1 caractère.');
		expect(
			translatorFor('en')({ code: 'max_length', params: { max: '1' } }),
		).toBe('At most 1 character.');
	});

	test('translates the same code into English', () => {
		const translate = translatorFor('en');
		expect(translate({ code: 'max_length', params: { max: '128' } })).toBe(
			'At most 128 characters.',
		);
	});

	test('falls back to the generic sentence for an unknown code', () => {
		expect(translatorFor('fr')({ code: 'no_such_code', params: {} })).toBe(
			"Cette valeur n'est pas valide.",
		);
	});
});
