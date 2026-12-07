import { describe, expect, test } from 'vitest';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';

import { negotiateLocale, resolveLocaleFromCookie } from './server';

const makeCookie = (value: string | undefined): string => {
	if (!value) {
		return '';
	}

	return `${LOCALE_COOKIE_KEY}=${value}`;
};

describe('i18n.server', () => {
	test('resolves French locale from cookie', () => {
		expect(resolveLocaleFromCookie(makeCookie('fr'))).toBe('fr');
	});

	test('returns null when the cookie is unsupported or absent', () => {
		expect(resolveLocaleFromCookie(makeCookie('de'))).toBeNull();
		expect(resolveLocaleFromCookie(undefined)).toBeNull();
	});

	test('negotiates the browser language when there is no cookie', () => {
		expect(negotiateLocale(undefined, 'fr-FR,fr;q=0.9,en;q=0.8')).toBe('fr');
		expect(negotiateLocale('', 'de')).toBe('en');
	});

	test('an explicit cookie wins over Accept-Language', () => {
		expect(negotiateLocale(makeCookie('en'), 'fr')).toBe('en');
	});
});
